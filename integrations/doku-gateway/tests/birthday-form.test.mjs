import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setup, customer, notification } from './fixtures.mjs';
import { createWorker as production } from '../src/index.mjs';
import { createWorker as sandbox } from '../sandbox-src/index.mjs';
import { birthdayResult, birthdayFormAction } from '../src/birthday-form.mjs';
import { runFulfillment } from '../src/fulfillment.mjs';

const productRepo = process.env.BIRTHDAY_PRODUCT_REPO || 'C:/Users/aldor/OneDrive/Desktop/Valentine-Platform/tmp/birthday-dfy-work/product';
const product = (await import(pathToFileURL(`${productRepo}/worker/src/index.js`))).default;

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

class KV {
  values = new Map();
  async get(k, type) {
    const value = this.values.get(k);
    return value === undefined ? null : type === 'json' ? JSON.parse(value) : value;
  }
  async put(k, v) { this.values.set(k, String(v)); }
  async delete(k) { this.values.delete(k); }
  async list({ prefix = '' } = {}) {
    return {
      keys: [...this.values.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })),
      list_complete: true
    };
  }
}

class R2 {
  values = new Map();
  async put(key, value) {
    const bytes = value instanceof Uint8Array ? value.slice() : new Uint8Array(await new Response(value).arrayBuffer());
    this.values.set(key, bytes);
  }
  async get(key) {
    const bytes = this.values.get(key);
    if (!bytes) return null;
    return {
      size: bytes.length,
      body: new ReadableStream({
        start(c) { c.enqueue(bytes); c.close(); }
      })
    };
  }
  async list({ prefix = '' } = {}) {
    return {
      objects: [...this.values.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })),
      truncated: false
    };
  }
  async delete(keys) {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.values.delete(k);
  }
}

function prepare(sb = false) {
  const t = setup();
  t.env.DB.sqlite.exec(readFileSync(new URL('../migrations/001-confession-form-doku.sql', import.meta.url), 'utf8'));
  if (sb) {
    t.env.DB.sqlite.exec(
      readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')
        .split('CREATE TABLE inventory')[0]
        .replaceAll('doku_', 'sandbox_')
    );
    t.env.DB.sqlite.exec(readFileSync(new URL('../migrations/001-confession-form-sandbox.sql', import.meta.url), 'utf8'));
  }
  const sharedKv = new KV();
  const sharedR2 = new R2();
  const env = {
    ENVIRONMENT: 'test',
    PUBLIC_GIFT_BASE_URL: 'https://snoopy.for-you-always.my.id',
    PUBLIC_MEDIA_BASE_URL: 'https://snoopy.for-you-always.my.id',
    ALLOWED_ORIGINS: 'https://snoopy.for-you-always.my.id',
    MEDIA_BASE_URL: 'https://media.test',
    PROJECT_SIGNING_SECRET: 'legacy-signing-secret-' + 'z'.repeat(32),
    DFY_ACCESS_SECRET: 'qa-access-' + 'a'.repeat(40),
    BIRTHDAY_DFY_INGEST_SECRET: 'qa-ingest-' + 'b'.repeat(40),
    ADMIN_SECRET: 'existing-password',
    INTERNAL_GENERATOR_SECRET: 'internal-secret',
    GIFT_KV: sharedKv,
    BIRTHDAY_DFY_KV: sharedKv,
    MEDIA_BUCKET: sharedR2,
    DFY_MEDIA_BUCKET: sharedR2
  };
  let loseAck = false;
  let failed = false;
  let called = 0;
  Object.assign(t.env, {
    DOKU_ENV: sb ? 'sandbox' : 'production',
    TEST_ACCESS_TOKEN: t.env.STOREFRONT_ACCESS_TOKEN,
    SANDBOX_EMAIL_ALLOWLIST: customer.email,
    BIRTHDAY_FORM_ENABLED: 'true',
    BIRTHDAY_DFY_INGEST_SECRET: env.BIRTHDAY_DFY_INGEST_SECRET,
    SNOOPY_GENERATOR_SECRET: env.INTERNAL_GENERATOR_SECRET,
    BIRTHDAY_DFY_WORKER: {
      async fetch(url, init) {
        called += 1;
        if (failed) return Response.json({ error: 'Temporarily unavailable' }, { status: 503 });
        const response = await product.fetch(
          new Request('https://snoopy.for-you-always.my.id' + new URL(url).pathname, init),
          env
        );
        if (loseAck) {
          loseAck = false;
          return Response.json({ error: 'Lost ACK' }, { status: 503 });
        }
        return response;
      }
    }
  });
  const transport = (url, init) =>
    new URL(url).hostname === 'api-sandbox.doku.com'
      ? (t.calls.payment.push(JSON.parse(init.body)), Promise.resolve(Response.json({ response: { payment: { url: 'https://sandbox.doku.com/qa' } } })))
      : t.fetchImpl(url, init);
  return {
    ...t,
    app: (sb ? sandbox : production)(transport),
    table: sb ? 'sandbox' : 'doku',
    productEnv: env,
    fail: v => (failed = v),
    lose: () => (loseAck = true),
    called: () => called
  };
}

const req = (items = [{ id: 'birthday_dfy', quantity: 1 }], key = crypto.randomUUID()) =>
  new Request('https://qa-gateway.invalid/api/checkout', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer functional-test-access-12345678901234567890',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ idempotency_key: key, items, customer })
  });

const view = async (t, invoice) =>
  (
    await t.app.fetch(
      new Request('https://qa-gateway.invalid/api/orders/' + invoice, {
        headers: { Authorization: 'Bearer ' + t.env.STOREFRONT_ACCESS_TOKEN }
      }),
      t.env,
      t.ctx
    )
  ).json();

for (const sb of [false, true]) {
  test((sb ? 'sandbox' : 'production-source local') + ' Birthday paid -> private form, email, Detail, Studio apply and publish', async () => {
    const t = prepare(sb);
    const request = req();
    const r = await t.app.fetch(request.clone(), t.env, t.ctx);
    assert.equal(r.status, 201);
    const pending = await r.json();
    assert.equal(pending.amount, 40000);
    assert.equal(t.called(), 0);
    await t.app.fetch(request, t.env, t.ctx);
    assert.equal(t.calls.payment.length, 1);

    const raw = t.env.DB.sqlite.prepare('SELECT * FROM ' + t.table + '_orders WHERE invoice=?').get(pending.invoice);
    assert.equal(JSON.parse(raw.items_json)[0].intake_mode, 'form_v1');

    await t.app.fetch(await notification(t.env, pending.invoice, 40000), t.env, t.ctx);
    await t.flush();
    const paid = await view(t, pending.invoice);
    const row = t.env.DB.sqlite.prepare('SELECT * FROM ' + t.table + '_fulfillment_items WHERE invoice=?').get(pending.invoice);
    assert.equal(paid.fulfillment.status, 'ready', JSON.stringify(paid));
    assert.equal(paid.fulfillment.studio_url, null);
    assert.equal(paid.fulfillment.customer_action_type, 'form');
    assert.equal(t.calls.email.length, 1);
    assert.match(t.calls.email[0].html, /Isi form Birthday Scrapbook/);
    assert.equal(t.calls.email[0].html.includes(row.studio_url), false);
    assert.equal(JSON.stringify(paid).includes(row.studio_url), false);
    assert.equal(row.project_id.startsWith('bdfy-'), true);

    const call = async (path, cap, body, method = body ? 'POST' : 'GET', extraHeaders = {}) => {
      const response = await product.fetch(
        new Request('https://snoopy.for-you-always.my.id/api/dfy' + path, {
          method,
          headers: {
            ...(cap ? { Authorization: 'Bearer ' + cap } : {}),
            ...(body && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}),
            ...extraHeaders
          },
          body: body ? (body instanceof Uint8Array ? body : JSON.stringify(body)) : undefined
        }),
        t.productEnv
      );
      const data = await response.json();
      assert.equal(response.status, 200, JSON.stringify(data));
      return data;
    };

    const id = row.project_id;
    const ft = new URL(row.form_url).hash.slice(7);
    const st = new URL(row.studio_url).hash.slice(7);
    const lib = await call('/library', null);
    const uploaded = await call('/form/' + id + '/uploads/photo', ft, PNG_BYTES, 'PUT', {
      'Content-Type': 'image/png',
      'X-Operation-Id': crypto.randomUUID(),
      'X-Filename': 'foto.png'
    });
    const f = await call('/form/' + id, ft);
    Object.assign(f.draft, {
      theme: 'snoopy',
      customerName: 'Raka Pratama',
      recipient: 'Nadia',
      sender: 'Raka',
      birthdayDate: '2027-01-20',
      writingMode: 'self',
      self: {
        warmWish: 'Selamat ulang tahun Nadia!',
        warmSignature: 'Raka',
        letterGreeting: 'Untuk Nadia,',
        letterBody: "Literal text 'ok'.\n\nParagraf kedua.",
        letterSignoff: 'Salam,\nRaka'
      },
      gallery: [{
        id: 'g1',
        mediaType: 'image',
        assetId: uploaded.assetId,
        filename: 'foto.png',
        mime: 'image/png',
        size: PNG_BYTES.length,
        title: 'Kopi Sore',
        story: 'Hangat'
      }],
      music: {
        tracks: [{
          id: 't1',
          sourceType: 'catalog',
          catalogId: lib.tracks[0].id,
          title: lib.tracks[0].title,
          artist: lib.tracks[0].artist
        }],
        teamMusic: false,
        teamMusicNote: ''
      },
      acknowledged: true
    });
    await call('/form/' + id + '/submit', ft, {
      operationId: crypto.randomUUID(),
      baseVersion: f.version,
      draft: f.draft
    });

    const admin = (await call('/admin/session', null, { password: t.productEnv.ADMIN_SECRET })).token;
    const detail = await call('/admin/orders/' + id, admin);
    assert.equal(detail.order.orderId, sb ? 'DOKU-SANDBOX-' + pending.invoice : pending.invoice);

    let studio = await call('/studio/' + id, st);
    await call('/studio/' + id + '/apply', st, {
      operationId: crypto.randomUUID(),
      baseVersion: studio.version,
      revision: 1
    });
    studio = await call('/studio/' + id, st);
    assert.deepEqual(studio.config.letter.paragraphs, ["Literal text 'ok'.", 'Paragraf kedua.']);

    await call('/studio/' + id + '/publish', st, {
      operationId: crypto.randomUUID(),
      baseVersion: studio.version
    });
    const pubGift = await call('/gifts/' + id);
    assert.equal(pubGift.project.identity.recipient, 'Nadia');
  });
}

test('Promised Birthday form survives rollback and lost ingestion ACK without a second charge/project/email', async () => {
  const t = prepare();
  const pending = await (await t.app.fetch(req(), t.env, t.ctx)).json();
  t.lose();
  t.env.BIRTHDAY_FORM_ENABLED = 'false';
  await t.app.fetch(await notification(t.env, pending.invoice, 40000), t.env, t.ctx);
  await t.flush();
  assert.equal((await view(t, pending.invoice)).fulfillment.customer_action_type, 'form');
  assert.equal(t.calls.email.length, 0);
  t.env.DB.sqlite.prepare('UPDATE doku_fulfillment_items SET updated_at=0 WHERE invoice=?').run(pending.invoice);
  await t.app.fetch(
    new Request('https://qa-gateway.invalid/api/orders/' + pending.invoice + '/fulfill', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + t.env.STOREFRONT_ACCESS_TOKEN }
    }),
    t.env,
    t.ctx
  );
  assert.equal((await view(t, pending.invoice)).fulfillment.status, 'ready');
  assert.equal(t.calls.payment.length, 1);
  assert.equal(t.calls.email.length, 1);
  assert.equal([...t.productEnv.BIRTHDAY_DFY_KV.values.keys()].filter(k => k.startsWith('birthday-dfy:order:')).length, 1);
});

test('Old Birthday DFY snapshots retain WhatsApp intake and Self Edit keeps Rp25.000 generator', async () => {
  const t = prepare();
  const invoice = 'FYADK' + 'B'.repeat(24);
  const time = Math.floor(Date.now() / 1000);
  let oldCalls = 0;
  t.env.SNOOPY_WORKER = {
    async fetch(url) {
      if (new URL(url).pathname === '/api/internal/projects') {
        oldCalls += 1;
        return Response.json({ projectId: 'gift-oldqa123456', studioUrl: 'https://snoopy.for-you-always.my.id/studio/gift-oldqa123456' });
      }
      return Response.json({ error: 'unexpected' }, { status: 404 });
    }
  };
  t.env.DB.sqlite
    .prepare("INSERT INTO doku_orders(invoice,idempotency_key,fingerprint,request_id,request_body,amount,items_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'paid',?,?)")
    .run(invoice, crypto.randomUUID(), 'qa', crypto.randomUUID(), JSON.stringify({ customer }), 40000, JSON.stringify([{ id: 'birthday_dfy', quantity: 1 }]), time, time);
  await runFulfillment(t.env, invoice, t.fetchImpl);
  assert.equal((await view(t, invoice)).fulfillment.customer_action_type, undefined);
  assert.match(t.calls.email[0].html, /Kirim bahan via WhatsApp/);
  assert.equal(t.called(), 0);
  assert.equal(oldCalls, 1);

  const self = await t.app.fetch(req([{ id: 'birthday', quantity: 1 }]), t.env, t.ctx);
  assert.equal(self.status, 201);
  assert.equal((await self.json()).amount, 25000);
});

test('Birthday rejects spoofed prices, multiple DFY, delivery add-on and client intake flags', async () => {
  const t = prepare();
  for (const items of [
    [{ id: 'birthday_dfy', quantity: 2 }],
    [{ id: 'birthday_dfy', quantity: 1, price: 1 }],
    [{ id: 'birthday_dfy', quantity: 1, intake_mode: 'form_v1' }],
    [{ id: 'birthday_dfy', quantity: 1, delivery_mode: 'anonymous' }],
    [{ id: 'birthday_dfy', quantity: 1 }, { id: 'letter', quantity: 1 }]
  ]) {
    assert.equal((await t.app.fetch(req(items), t.env, t.ctx)).status, 400);
  }
  assert.equal(t.calls.payment.length, 0);
});

test('Birthday URL validation requires explicit ID, correct role, trusted host and distinct tokens', () => {
  const id = 'bdfy-' + 'a'.repeat(24);
  const form = 'https://snoopy.for-you-always.my.id/form/' + id + '#token=' + 'b'.repeat(43);
  const studio = 'https://snoopy.for-you-always.my.id/studio/' + id + '#token=' + 'c'.repeat(43);
  assert.equal(birthdayResult({ projectId: id, formUrl: form, studioUrl: studio }, {}).projectId, id);
  for (const data of [
    { formUrl: form, studioUrl: studio },
    { projectId: id, formUrl: studio, studioUrl: form },
    { projectId: id, formUrl: form.replace('snoopy.for-you-always.my.id', 'evil.test'), studioUrl: studio },
    { projectId: id, formUrl: form, studioUrl: studio.replace('c'.repeat(43), 'b'.repeat(43)) }
  ]) {
    assert.throws(() => birthdayResult(data, {}));
  }
  assert.equal(
    birthdayFormAction({
      product_id: 'birthday_dfy',
      status: 'ready',
      customer_action_type: 'form',
      form_url: form,
      customer_action_url: form
    }).form_url,
    form
  );
});
