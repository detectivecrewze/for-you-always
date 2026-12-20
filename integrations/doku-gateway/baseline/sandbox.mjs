var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/catalog.mjs
var SELF_SERVICE = Object.freeze({
  "confession-page": { name: "Confession Page", price: 2e4 },
  "izin-main": { name: "Izin Main", price: 15e3 },
  invitation: { name: "Invitation Edition", price: 2e4 },
  loves: { name: "Memoria", price: 4e4 },
  letter: { name: "Letter", price: 2e4 },
  voices: { name: "Voices", price: 2e4 },
  retro: { name: "Retro", price: 2e4 },
  mixtape: { name: "Mixtape", price: 2e4 },
  birthday: { name: "Birthday Scrapbook", price: 25e3 },
  storybook: { name: "Storybook", price: 25e3 },
  arcade: { name: "Arcade", price: 25e3 },
  wrapped: { name: "Wrapped", price: 25e3 },
  sorry: { name: "Sorry", price: 15e3 },
  plan: { name: "The Plan", price: 3e4 }
});
var DONE_FOR_YOU_IDS = Object.freeze([
  "sorry",
  "letter",
  "voices",
  "retro",
  "mixtape",
  "invitation",
  "birthday",
  "storybook",
  "arcade",
  "wrapped",
  "izin-main",
  "confession-page"
]);
var CATALOG = Object.freeze({
  ...SELF_SERVICE,
  ...Object.fromEntries(DONE_FOR_YOU_IDS.map((id) => [`${id}_dfy`, {
    name: `${SELF_SERVICE[id].name} (Terima Jadi)`,
    price: SELF_SERVICE[id].price + 15e3
  }]))
});
function validateCheckout(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Data tidak valid.");
  const allowed = ["items", "customer", "idempotency_key", "return_to_local"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Harga dan invoice ditentukan server.");
  if (input.return_to_local !== void 0 && input.return_to_local !== true) throw new Error("Tujuan kembali tidak valid.");
  if (!/^[0-9a-f-]{36}$/i.test(input.idempotency_key || "")) throw new Error("Idempotency key wajib berupa UUID.");
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 5) throw new Error("Pilih 1\u20135 produk.");
  const seen = /* @__PURE__ */ new Set();
  const items = input.items.map((item) => {
    if (!item || Object.keys(item).some((key) => !["id", "quantity"].includes(key)) || !Object.hasOwn(CATALOG, item.id) || item.quantity !== 1 || seen.has(item.id)) throw new Error("Produk atau jumlah tidak valid.");
    seen.add(item.id);
    return { id: item.id, name: CATALOG[item.id].name, quantity: 1, price: CATALOG[item.id].price };
  }).sort((a, b) => a.id.localeCompare(b.id));
  if (items.some((item) => item.id.endsWith("_dfy")) && items.length !== 1) {
    throw new Error("Terima Jadi hanya dapat dibeli sebagai satu produk per checkout.");
  }
  if (items.some((item) => ["plan", "sorry", "loves"].includes(item.id)) && items.length !== 1) {
    throw new Error("Produk ini hanya dapat dibeli sebagai satu produk per checkout.");
  }
  const customer = input.customer;
  if (!customer || typeof customer.name !== "string" || !customer.name.trim() || customer.name.length > 100 || typeof customer.email !== "string" || customer.email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) throw new Error("Nama dan email pengujian wajib diisi.");
  let phone = String(customer.phone || "").replace(/[\s()+.-]/g, "");
  phone = phone.startsWith("00") ? phone.slice(2) : phone.startsWith("0") ? `62${phone.slice(1)}` : phone;
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    throw new Error("Isi nomor WhatsApp dengan kode negara, misalnya +62 atau +60.");
  }
  return {
    items,
    amount: items.reduce((sum, item) => sum + item.price, 0),
    customer: { name: customer.name.trim(), email: customer.email.trim(), phone },
    ...input.return_to_local === true ? { returnToLocal: true } : {}
  };
}
__name(validateCheckout, "validateCheckout");

// src/doku.mjs
var API_ORIGIN = "https://api-sandbox.doku.com";
var encoder = new TextEncoder();
var timestamp = /* @__PURE__ */ __name(() => (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z"), "timestamp");
var base64 = /* @__PURE__ */ __name((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))), "base64");
async function digest(body2) {
  return base64(await crypto.subtle.digest("SHA-256", encoder.encode(body2)));
}
__name(digest, "digest");
function components({ clientId, requestId, requestTimestamp, target, bodyDigest }) {
  const values = [
    `Client-Id:${clientId}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${requestTimestamp}`,
    `Request-Target:${target}`
  ];
  if (bodyDigest !== void 0) values.push(`Digest:${bodyDigest}`);
  return values.join("\n");
}
__name(components, "components");
async function signature(secret, fields) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return `HMACSHA256=${base64(await crypto.subtle.sign("HMAC", key, encoder.encode(components(fields))))}`;
}
__name(signature, "signature");
function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
__name(equal, "equal");
async function verifyNotification(request, rawBody, env) {
  const clientId = request.headers.get("Client-Id");
  const requestId = request.headers.get("Request-Id");
  const requestTimestamp = request.headers.get("Request-Timestamp");
  if (clientId !== env.DOKU_CLIENT_ID?.trim() || !requestId || requestId.length > 128 || !requestTimestamp || !Number.isFinite(Date.parse(requestTimestamp)) || Date.parse(requestTimestamp) > Date.now() + 3e5) return false;
  const expected = await signature(env.DOKU_SECRET_KEY.trim(), {
    clientId,
    requestId,
    requestTimestamp,
    target: new URL(request.url).pathname,
    bodyDigest: await digest(rawBody)
  });
  return equal(expected, request.headers.get("Signature"));
}
__name(verifyNotification, "verifyNotification");
async function dokuRequest(env, target, { body: body2, requestId = crypto.randomUUID() } = {}, fetchImpl = fetch) {
  if (env.DOKU_ENV !== "sandbox") throw new Error("Sandbox environment required");
  const fields = {
    clientId: env.DOKU_CLIENT_ID.trim(),
    requestId,
    requestTimestamp: timestamp(),
    target
  };
  if (body2 !== void 0) fields.bodyDigest = await digest(body2);
  const response = await fetchImpl(`${API_ORIGIN}${target}`, {
    method: body2 === void 0 ? "GET" : "POST",
    headers: {
      "Client-Id": fields.clientId,
      "Request-Id": requestId,
      "Request-Timestamp": fields.requestTimestamp,
      Signature: await signature(env.DOKU_SECRET_KEY.trim(), fields),
      ...body2 === void 0 ? {} : { "Content-Type": "application/json" }
    },
    ...body2 === void 0 ? {} : { body: body2 },
    // Workerd accepts manual/follow; never follow provider redirects to another host.
    redirect: "manual",
    signal: AbortSignal.timeout(15e3)
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}
__name(dokuRequest, "dokuRequest");
function validatePaymentUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["sandbox.doku.com", "staging.doku.com"].includes(url.hostname) && !url.username && !url.password && (!url.port || url.port === "443");
  } catch {
    return false;
  }
}
__name(validatePaymentUrl, "validatePaymentUrl");

// src/generators.mjs
var originByProduct = Object.freeze({
  letter: "letter.for-you-always.my.id",
  voices: "voice.for-you-always.my.id",
  arcade: "arcade.for-you-always.my.id",
  retro: "retro.for-you-always.my.id",
  wrapped: "love.for-you-always.my.id",
  loves: "anniv.for-you-always.my.id",
  mixtape: "mixtape.for-you-always.my.id",
  invitation: "invitation.for-you-always.my.id",
  birthday: "snoopy.for-you-always.my.id",
  storybook: "storybook.for-you-always.my.id",
  sorry: "sorry.for-you-always.my.id",
  plan: "plan.for-you-always.my.id",
  "izin-main": "izin.for-you-always.my.id",
  "confession-page": "would.for-you-always.my.id"
});
function safeLink(value, product) {
  if (!value || typeof value !== "string") return null;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== originByProduct[product] || url.username || url.password || url.port && url.port !== "443") {
    throw new Error(`Generator ${product} mengembalikan alamat tidak dikenal`);
  }
  return url.href;
}
__name(safeLink, "safeLink");
async function post(url, payload, secret, fetchImpl, binding) {
  if (!secret) throw new Error("Secret generator belum dikonfigurasi");
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify(payload),
    redirect: "manual",
    signal: AbortSignal.timeout(15e3)
  };
  const response = binding ? await binding.fetch(url, init) : await fetchImpl(url, init);
  if (!response.ok) throw new Error(`Generator gagal (HTTP ${response.status})`);
  return response.json();
}
__name(post, "post");
async function generateGift(productId, invoice, customer, env, fetchImpl = fetch, giftIdFormat = 1) {
  const product = productId.replace(/_dfy$/, "");
  const orderId = `DOKU-SANDBOX-${invoice}`;
  let data;
  if (["mixtape", "invitation", "loves"].includes(product)) {
    const host = originByProduct[product];
    const secret = {
      mixtape: env.MIXTAPE_GENERATOR_SECRET,
      invitation: env.INVITATION_GENERATOR_SECRET,
      loves: env.LOVES_GENERATOR_SECRET
    }[product];
    data = await post(
      `https://${host}/api/generate-link`,
      { order_id: orderId, quota: 1 },
      secret,
      fetchImpl
    );
  } else if (["birthday", "storybook", "sorry"].includes(product)) {
    const binding = { birthday: env.SNOOPY_WORKER, storybook: env.STORYBOOK_WORKER, sorry: env.SORRY_WORKER }[product];
    const host = { birthday: "snoopy-gift-api.aldoramadhan16.workers.dev", storybook: "storybook-gift-api.aldoramadhan16.workers.dev", sorry: "sorry-letter-api.aldoramadhan16.workers.dev" }[product];
    const secret = { birthday: env.SNOOPY_GENERATOR_SECRET, storybook: env.STORYBOOK_GENERATOR_SECRET, sorry: env.SORRY_GENERATOR_SECRET }[product];
    data = await post(`https://${host}/api/internal/projects`, {
      source: "pakasir",
      idempotencyKey: `${orderId}:${product}`
    }, secret, fetchImpl, binding);
  } else if (["plan", "izin-main", "confession-page"].includes(product)) {
    const config = {
      plan: ["the-plan-prod-api.aldoramadhan16.workers.dev", env.THE_PLAN_INGEST_SECRET, env.THE_PLAN_WORKER],
      "izin-main": ["izin-main.aldoramadhan16.workers.dev", env.IZIN_MAIN_INGEST_SECRET, env.IZIN_MAIN_WORKER],
      "confession-page": ["crush-note-sandbox-api.aldoramadhan16.workers.dev", env.CRUSH_NOTE_INGEST_SECRET, env.CRUSH_NOTE_WORKER]
    }[product];
    data = await post(`https://${config[0]}/api/integrations/orders`, {
      orderId,
      customerName: customer.name,
      customerEmail: customer.email,
      customerWhatsapp: customer.phone,
      locale: "id"
    }, config[1], fetchImpl, config[2]);
  } else if (["letter", "voices", "arcade", "retro", "wrapped"].includes(product)) {
    const binding = {
      letter: env.LETTER_WORKER,
      voices: env.VOICES_WORKER,
      arcade: env.ARCADE_WORKER,
      retro: env.RETRO_WORKER,
      wrapped: env.WRAPPED_WORKER
    }[product];
    if (!binding) throw new Error(`Binding ${product} belum dikonfigurasi`);
    const targetId = giftIdFormat === 2 ? `gift-sandbox-${invoice.toLowerCase().replace(/^order-/, "")}` : `gift-doku-sandbox-${invoice.toLowerCase()}`;
    const token = product === "wrapped" ? env.WRAPPED_GENERATOR_SECRET : env.LEGACY_GENERATOR_SECRET;
    data = await post("https://product.internal/generate-link", {
      id: targetId,
      studioPassword: null,
      isPremium: true
    }, token, fetchImpl, binding);
  } else throw new Error(`Produk ${product} belum didukung`);
  let rawUrl = data?.formUrl || data?.studioUrl || data?.url || data?.link;
  if (product === "loves" && typeof rawUrl === "string") {
    rawUrl = rawUrl.replace("://love.for-you-always.my.id/", "://anniv.for-you-always.my.id/");
  }
  let studioUrl = safeLink(rawUrl, product);
  if (!studioUrl) throw new Error(`Generator ${product} tidak memberi link akses`);
  if (product === "voices") studioUrl = studioUrl.replace("/studio/", "/studio-premium/");
  const giftUrl = safeLink(data?.giftUrl || null, product);
  return {
    projectId: String(data?.projectId || new URL(studioUrl).pathname.split("/").filter(Boolean).at(-1) || ""),
    studioUrl,
    giftUrl
  };
}
__name(generateGift, "generateGift");

// src/fulfillment.mjs
var now = /* @__PURE__ */ __name(() => Math.floor(Date.now() / 1e3), "now");
var changes = /* @__PURE__ */ __name((result) => Number(result.meta?.changes || 0), "changes");
function safeError(error) {
  return String(error?.message || error || "sandbox fulfillment failed").replace(/[\r\n\t]+/g, " ").slice(0, 180);
}
__name(safeError, "safeError");
function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}
__name(escapeHtml, "escapeHtml");
function customerFromOrder(order) {
  try {
    return JSON.parse(order.request_body)?.customer || {};
  } catch {
    return {};
  }
}
__name(customerFromOrder, "customerFromOrder");
function emailAllowed(env, email) {
  const allowed = String(env.SANDBOX_EMAIL_ALLOWLIST || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(String(email || "").trim().toLowerCase());
}
__name(emailAllowed, "emailAllowed");
async function fulfillmentRow(env, invoice, productId) {
  return env.DB.prepare("SELECT * FROM sandbox_fulfillment_items WHERE invoice = ? AND product_id = ?").bind(invoice, productId).first();
}
__name(fulfillmentRow, "fulfillmentRow");
async function fulfillmentRows(env, invoice) {
  const result = await env.DB.prepare("SELECT * FROM sandbox_fulfillment_items WHERE invoice = ? ORDER BY product_id").bind(invoice).all();
  return result.results || [];
}
__name(fulfillmentRows, "fulfillmentRows");
async function ensureFulfillment(env, order) {
  if (!order || order.status !== "paid") return null;
  let items;
  try {
    items = JSON.parse(order.items_json);
  } catch {
    items = [];
  }
  for (const item of items) {
    if (!item?.id) continue;
    await env.DB.prepare(`INSERT OR IGNORE INTO sandbox_fulfillment_items
      (invoice, product_id, status, email_status, created_at, updated_at)
      VALUES (?, ?, 'pending', 'pending', ?, ?)`).bind(order.invoice, item.id, now(), now()).run();
  }
  return fulfillmentRows(env, order.invoice);
}
__name(ensureFulfillment, "ensureFulfillment");
async function createProject(order, productId, env, fetchImpl) {
  const items = JSON.parse(order.items_json);
  const giftIdFormat = items.find((item) => item.id === productId)?.gift_id_format || 1;
  return generateGift(productId, order.invoice, customerFromOrder(order), env, fetchImpl, giftIdFormat);
}
__name(createProject, "createProject");
function emailHtml({ name, invoice, amount, rows, orderItems, statusUrl }) {
  const doneForYou = rows.length === 1 && rows[0].product_id.endsWith("_dfy");
  const links = rows.map((row) => {
    const productId = row.product_id;
    const label = orderItems.find((item) => item.id === productId)?.name || productId;
    const intakeMessage = `Halo For You, Always. Saya sudah membayar layanan Terima Jadi untuk ${productId.replace(/_dfy$/, "")}. Order ID: ${invoice}. Saya siap mengirim bahan yang diperlukan.`;
    const actionUrl = productId.endsWith("_dfy") ? `https://wa.me/6281936109076?text=${encodeURIComponent(intakeMessage)}` : row.studio_url;
    const actionLabel = productId.endsWith("_dfy") ? "Kirim bahan via WhatsApp" : "Buka Studio";
    return `<div style="margin:0 0 12px;padding:22px;border:1px solid #e9d9cf;border-radius:18px;background:#fffdf9">
      <p style="margin:0 0 6px;color:#a33b4d;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Kado digital</p>
      <h2 style="margin:0 0 18px;color:#342923;font-family:Georgia,serif;font-size:22px;font-weight:normal">${escapeHtml(label)}</h2>
      <a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#ab3548;color:#fff;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:14px;font-weight:700">${actionLabel} &rarr;</a>
    </div>`;
  }).join("");
  const headline = doneForYou ? "Pesananmu sudah kami terima." : rows.length > 1 ? "Semua gift kamu sudah siap." : "Gift kamu sudah siap.";
  const guidance = doneForYou ? "Kirim bahan melalui tombol di bawah agar tim kami dapat mulai merangkai gift kamu." : "Buka Studio untuk mulai menyusun gift personalmu.";
  return `<!doctype html><html lang="id"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;padding:0;background:#f6eee8;color:#342923;font-family:Arial,sans-serif">
    <div style="max-width:600px;margin:0 auto;padding:24px 12px 40px">
      <div style="background:#2c1920;border-radius:24px 24px 0 0;padding:25px 30px;color:#fff8f0">
        <span style="font-family:Georgia,serif;font-size:23px">For you, Always.</span>
        <span style="display:block;margin-top:9px;color:#eed3d3;font-size:11px;letter-spacing:2px;text-transform:uppercase">Kado kecil, cerita besar</span>
      </div>
      <div style="background:#fffaf4;border:1px solid #ead9cf;border-top:0;border-radius:0 0 24px 24px;padding:32px 30px">
        <span style="display:inline-block;background:#e9f4e9;color:#28733a;padding:8px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px">\u2713 PEMBAYARAN BERHASIL</span>
        <h1 style="margin:20px 0 12px;font-family:Georgia,serif;font-size:32px;line-height:1.2;font-weight:normal">${headline}</h1>
        <p style="margin:0 0 24px;color:#705f58;font-size:15px;line-height:1.7">Halo ${escapeHtml(name)}, terima kasih sudah mempercayakan momen ini kepada kami. ${guidance}</p>
        ${links}
        <div style="margin:24px 0;padding:20px;border:1px dashed #d9bdb3;border-radius:16px;background:#fbf3ed">
          <p style="margin:0 0 12px;color:#a33b4d;font-size:11px;font-weight:700;letter-spacing:2px">DETAIL PESANAN</p>
          <p style="margin:0 0 8px;font-size:13px;color:#705f58">Nomor pesanan<br><strong style="display:inline-block;margin-top:4px;color:#342923;overflow-wrap:anywhere">${escapeHtml(invoice)}</strong></p>
          <p style="margin:0;font-size:13px;color:#705f58">Total pembayaran<br><strong style="display:inline-block;margin-top:4px;color:#342923">Rp ${Number(amount).toLocaleString("id-ID")}</strong></p>
        </div>
        <a href="${escapeHtml(statusUrl)}" style="display:inline-block;border:1px solid #ab3548;color:#9a3042;text-decoration:none;padding:13px 20px;border-radius:999px;font-size:14px;font-weight:700">Lacak status pesanan &rarr;</a>
        <p style="margin:16px 0 0;color:#8b7b73;font-size:12px;line-height:1.6">Simpan email ini agar link Studio dan nomor pesanan mudah ditemukan kembali.</p>
      </div>
      <p style="margin:20px 16px;color:#8f7e76;font-size:11px;line-height:1.6;text-align:center">For you, Always. \xB7 Dibuat dengan hati, untuk seseorang yang berarti.</p>
    </div></body></html>`;
}
__name(emailHtml, "emailHtml");
async function sendEmail(order, rows, env, fetchImpl) {
  const customer = customerFromOrder(order);
  const email = String(customer.email || "").trim().toLowerCase();
  if (!env.RESEND_API_KEY) return { status: "disabled", error: "RESEND_API_KEY belum dikonfigurasi" };
  if (!emailAllowed(env, email)) return { status: "blocked", error: "Email tidak termasuk allowlist sandbox" };
  const statusUrl = `${String(env.PUBLIC_BASE_URL).replace(/\/$/, "")}/?invoice=${encodeURIComponent(order.invoice)}`;
  const orderItems = JSON.parse(order.items_json);
  const doneForYou = rows.length === 1 && rows[0].product_id.endsWith("_dfy");
  const idempotencyKey = rows.length === 1 && orderItems.length === 1 ? `doku-sandbox-${order.invoice}-${rows[0].product_id}-access` : `doku-sandbox-${order.invoice}-bundle-access`;
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey
    },
    body: JSON.stringify({
      from: "For You Always <hello@for-you-always.my.id>",
      to: email,
      subject: doneForYou ? "Konfirmasi Terima Jadi \u2014 For you, Always." : rows.length > 1 ? "Semua Studio gift kamu siap \u2014 For you, Always." : "Studio gift kamu sudah siap \u2014 For you, Always.",
      html: emailHtml({
        name: customer.name || "Kak",
        invoice: order.invoice,
        amount: order.amount,
        rows,
        orderItems,
        statusUrl
      })
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(15e3)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.id !== "string") throw new Error(`Resend gagal (HTTP ${response.status})`);
  return { status: "sent", providerId: data.id };
}
__name(sendEmail, "sendEmail");
async function runItem(env, order, productId, fetchImpl) {
  const invoice = order.invoice;
  let row = await fulfillmentRow(env, invoice, productId);
  if (!row) return null;
  if (row.status !== "ready") {
    const claim = await env.DB.prepare(`UPDATE sandbox_fulfillment_items
      SET status = 'processing', attempts = attempts + 1, locked_until = ?, updated_at = ?
      WHERE invoice = ? AND product_id = ? AND (status = 'pending' OR (status = 'processing' AND locked_until <= ? AND attempts = 0))`).bind(now() + 120, now(), invoice, productId, now()).run();
    if (changes(claim)) {
      try {
        const result = await createProject(order, productId, env, fetchImpl);
        await env.DB.prepare(`UPDATE sandbox_fulfillment_items SET status = 'ready', locked_until = 0,
          project_id = ?, studio_url = ?, gift_url = ?, last_error = NULL, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(result.projectId, result.studioUrl, result.giftUrl, now(), invoice, productId).run();
      } catch (error) {
        await env.DB.prepare(`UPDATE sandbox_fulfillment_items SET status = 'needs_review', locked_until = 0,
          last_error = ?, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(safeError(error), now(), invoice, productId).run();
        return fulfillmentRow(env, invoice, productId);
      }
    }
  }
  return fulfillmentRow(env, invoice, productId);
}
__name(runItem, "runItem");
async function sendOrderEmail(env, order, fetchImpl) {
  const rows = await fulfillmentRows(env, order.invoice);
  if (!rows.length || rows.some((row) => row.status !== "ready")) return;
  const unsent = rows.filter((row) => row.email_status !== "sent");
  if (!unsent.length) return;
  const coordinator = unsent[0];
  const claim = await env.DB.prepare(`UPDATE sandbox_fulfillment_items SET email_status = 'sending',
    email_attempts = email_attempts + 1, email_locked_until = ?, updated_at = ?
    WHERE invoice = ? AND product_id = ? AND (email_status IN ('pending','failed','blocked','disabled')
    OR (email_status = 'sending' AND email_locked_until <= ?))`).bind(now() + 120, now(), order.invoice, coordinator.product_id, now()).run();
  if (!changes(claim)) return;
  try {
    const result = await sendEmail(order, unsent, env, fetchImpl);
    await env.DB.prepare(`UPDATE sandbox_fulfillment_items SET email_status = ?, email_locked_until = 0,
      email_provider_id = ?, email_sent_at = ?, last_error = ?, updated_at = ?
      WHERE invoice = ? AND email_status <> 'sent'`).bind(
      result.status,
      result.providerId || null,
      result.status === "sent" ? now() : null,
      result.error || null,
      now(),
      order.invoice
    ).run();
  } catch (error) {
    await env.DB.prepare(`UPDATE sandbox_fulfillment_items SET email_status = 'failed', email_locked_until = 0,
      last_error = ?, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(safeError(error), now(), order.invoice, coordinator.product_id).run();
  }
}
__name(sendOrderEmail, "sendOrderEmail");
async function runFulfillment(env, invoice, fetchImpl = fetch) {
  const order = await env.DB.prepare("SELECT * FROM sandbox_orders WHERE invoice = ?").bind(invoice).first();
  if (!order) throw new Error("Invoice sandbox tidak ditemukan");
  if (order.status !== "paid") return null;
  const rows = await ensureFulfillment(env, order);
  for (const row of rows) await runItem(env, order, row.product_id, fetchImpl);
  await sendOrderEmail(env, order, fetchImpl);
  return fulfillmentRows(env, invoice);
}
__name(runFulfillment, "runFulfillment");
async function fulfillmentView(env, invoice) {
  const rows = await fulfillmentRows(env, invoice);
  if (!rows.length) return { status: "not_started", email_status: "not_started" };
  const items = rows.map((row) => ({
    product_id: row.product_id,
    status: row.status,
    attempts: row.attempts,
    studio_url: row.product_id.endsWith("_dfy") ? null : row.studio_url,
    gift_url: row.product_id.endsWith("_dfy") ? null : row.gift_url,
    email_status: row.email_status,
    email_attempts: row.email_attempts
  }));
  return items.length === 1 ? items[0] : {
    status: items.every((item) => item.status === "ready") ? "ready" : "partial",
    email_status: items.every((item) => item.email_status === "sent") ? "sent" : items.every((item) => item.email_status === "blocked") ? "blocked" : items.every((item) => item.email_status === "disabled") ? "disabled" : "partial",
    items
  };
}
__name(fulfillmentView, "fulfillmentView");
async function runPendingFulfillments(env, fetchImpl = fetch) {
  const rows = await env.DB.prepare(`SELECT DISTINCT invoice FROM sandbox_fulfillment_items
    WHERE status = 'pending' OR (status = 'ready' AND
      (email_status IN ('pending','failed') OR (email_status = 'sending' AND email_locked_until <= ?)))
    ORDER BY updated_at LIMIT 5`).bind(now()).all();
  for (const row of rows.results || []) await runFulfillment(env, row.invoice, fetchImpl);
}
__name(runPendingFulfillments, "runPendingFulfillments");

// src/invoice.mjs
var INVOICE_PATTERN = /^(?:FYASB[0-9A-F]{24}|ORDER-[A-Z]{3,8}-[0-9]{13}[0-9A-F]{3})$/;
var CODES = Object.freeze({
  "confession-page": "CONFESS",
  "izin-main": "IZIN",
  invitation: "INVITE",
  loves: "LOVES",
  letter: "LETTER",
  voices: "VOICES",
  retro: "RETRO",
  mixtape: "MIXTAPE",
  birthday: "BDAY",
  storybook: "STORY",
  arcade: "ARCADE",
  wrapped: "WRAPPED",
  sorry: "SORRY",
  plan: "PLAN"
});
function createInvoice(items) {
  const id = items.length === 1 ? items[0].id.replace(/_dfy$/, "") : "bundle";
  const code = id === "bundle" ? "BUNDLE" : CODES[id];
  if (!code) throw new Error("Kode produk tidak dikenal.");
  return `ORDER-${code}-${Date.now()}${crypto.randomUUID().slice(0, 3).toUpperCase()}`;
}
__name(createInvoice, "createInvoice");

// src/index.mjs
var HttpError = class extends Error {
  static {
    __name(this, "HttpError");
  }
  constructor(status, message) {
    super(message);
    this.status = status;
  }
};
var fail = /* @__PURE__ */ __name((status, message) => {
  throw new HttpError(status, message);
}, "fail");
var json = /* @__PURE__ */ __name((data, status = 200) => Response.json(data, { status }), "json");
var now2 = /* @__PURE__ */ __name(() => Math.floor(Date.now() / 1e3), "now");
var changes2 = /* @__PURE__ */ __name((result) => Number(result.meta?.changes || 0), "changes");
var getOrder = /* @__PURE__ */ __name((env, invoice) => env.DB.prepare("SELECT * FROM sandbox_orders WHERE invoice = ?").bind(invoice).first(), "getOrder");
var SESSION_COOKIE = "fya_doku_sandbox_session";
var encoder2 = new TextEncoder();
var base64url = /* @__PURE__ */ __name((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, ""), "base64url");
function configReady(env) {
  return Boolean(env.DOKU_ENV === "sandbox" && env.DOKU_CLIENT_ID?.trim() && env.DOKU_SECRET_KEY?.trim() && !/[*…]/.test(env.DOKU_SECRET_KEY) && env.TEST_ACCESS_TOKEN?.length >= 32);
}
__name(configReady, "configReady");
function baseUrl(env) {
  let url;
  try {
    url = new URL(env.PUBLIC_BASE_URL);
  } catch {
    fail(503, "PUBLIC_BASE_URL belum valid.");
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) fail(503, "PUBLIC_BASE_URL harus origin HTTPS atau localhost.");
  return url.origin;
}
__name(baseUrl, "baseUrl");
async function body(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > 32768) fail(413, "Request terlalu besar.");
  try {
    return JSON.parse(text);
  } catch {
    fail(400, "JSON tidak valid.");
  }
}
__name(body, "body");
async function sessionMac(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder2.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return base64url(await crypto.subtle.sign("HMAC", key, encoder2.encode(payload)));
}
__name(sessionMac, "sessionMac");
async function createSession(env) {
  const payload = `${now2() + 7200}.${crypto.randomUUID()}`;
  return `${payload}.${await sessionMac(env.TEST_ACCESS_TOKEN, payload)}`;
}
__name(createSession, "createSession");
async function validSession(request, env) {
  const header = request.headers.get("Cookie") || "";
  const value = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3 || !/^\d+$/.test(parts[0]) || Number(parts[0]) < now2()) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  return equal(parts[2], await sessionMac(env.TEST_ACCESS_TOKEN, payload));
}
__name(validSession, "validSession");
async function authorize(request, env) {
  if (!env.TEST_ACCESS_TOKEN || env.TEST_ACCESS_TOKEN.length < 32) fail(503, "Password pengujian belum diisi.");
  const bearer = equal(request.headers.get("Authorization"), `Bearer ${env.TEST_ACCESS_TOKEN}`);
  if (!bearer && !await validSession(request, env)) fail(401, "Sesi pengujian belum aktif. Silakan masuk kembali.");
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) fail(403, "Origin tidak diizinkan.");
}
__name(authorize, "authorize");
async function viewOrder(env, order) {
  const receipt = await env.DB.prepare("SELECT kind FROM sandbox_receipts WHERE invoice = ?").bind(order.invoice).first();
  const fulfillment = await fulfillmentView(env, order.invoice);
  return {
    invoice: order.invoice,
    amount: order.amount,
    items: JSON.parse(order.items_json),
    status: order.status,
    payment_url: order.payment_url,
    created_at: order.created_at,
    environment: "sandbox",
    receipt: receipt?.kind || null,
    fulfillment,
    email_delivery: fulfillment.email_status
  };
}
__name(viewOrder, "viewOrder");
async function applyPayment(env, invoice, payload, eventId, source, bodyHash) {
  const order = await getOrder(env, invoice);
  if (!order) fail(404, "Invoice sandbox tidak ditemukan.");
  if (payload?.order?.invoice_number !== invoice || Number(payload?.order?.amount) !== order.amount || !Number.isFinite(Number(payload?.order?.amount))) fail(400, "Invoice atau nominal pembayaran tidak sesuai.");
  const previous = await env.DB.prepare("SELECT body_hash FROM sandbox_events WHERE event_id = ?").bind(eventId).first();
  if (previous) {
    if (previous.body_hash !== bodyHash) fail(409, "Event ID sudah digunakan dengan data berbeda.");
    return;
  }
  const providerStatus = payload?.transaction?.status;
  const next = providerStatus === "SUCCESS" ? "paid" : providerStatus === "REFUNDED" ? "refunded" : providerStatus === "EXPIRED" || payload?.order?.status === "ORDER_EXPIRED" ? "expired" : null;
  const statements = [env.DB.prepare(`INSERT OR IGNORE INTO sandbox_events
    (event_id, invoice, body_hash, provider_status, source, received_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(eventId, invoice, bodyHash, String(providerStatus || "UNKNOWN"), source, now2())];
  if (next) {
    const predicate = next === "paid" ? "status IN ('pending', 'expired')" : next === "refunded" ? "status IN ('paid', 'refunded')" : "status = 'pending'";
    statements.push(env.DB.prepare(`UPDATE sandbox_orders SET status = ?, updated_at = ? WHERE invoice = ? AND ${predicate}`).bind(next, now2(), invoice));
    if (next === "paid") statements.push(env.DB.prepare(`INSERT OR IGNORE INTO sandbox_receipts (invoice, created_at)
      SELECT invoice, ? FROM sandbox_orders WHERE invoice = ? AND status = 'paid'`).bind(now2(), invoice));
  }
  await env.DB.batch(statements);
}
__name(applyPayment, "applyPayment");
function createWorker(fetchImpl = fetch) {
  async function route(request, env, ctx) {
    const url = new URL(request.url);
    if (env.DOKU_ENV !== "sandbox") fail(503, "Gateway ini hanya boleh berjalan dalam mode sandbox.");
    if (url.pathname === "/api/health" && request.method === "GET") return json({ environment: "sandbox", configured: configReady(env), fulfillment: "digital-catalog" });
    if (url.pathname === "/api/doku/notifications") {
      if (request.method !== "POST") fail(405, "Method tidak diizinkan.");
      if (!configReady(env)) fail(503, "Konfigurasi sandbox belum lengkap.");
      const raw = await request.text();
      if (new TextEncoder().encode(raw).length > 32768) fail(413, "Request terlalu besar.");
      if (!await verifyNotification(request, raw, env)) fail(401, "Signature DOKU tidak valid.");
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        fail(400, "JSON tidak valid.");
      }
      const invoice = payload?.order?.invoice_number;
      if (!INVOICE_PATTERN.test(invoice || "")) fail(400, "Bukan invoice sandbox ini.");
      await applyPayment(env, invoice, payload, `notify:${request.headers.get("Request-Id")}`, "notification", await digest(raw));
      const order = await getOrder(env, invoice);
      if (order?.status === "paid") {
        const fulfillment = await ensureFulfillment(env, order);
        if (fulfillment?.some((item) => item.status === "pending")) ctx?.waitUntil(runFulfillment(env, invoice, fetchImpl));
      }
      return json({ received: true });
    }
    if (url.pathname === "/api/session") {
      if (request.method === "POST") {
        if (!env.TEST_ACCESS_TOKEN || env.TEST_ACCESS_TOKEN.length < 32) fail(503, "Password pengujian belum diisi.");
        const input = await body(request);
        if (!equal(input?.token, env.TEST_ACCESS_TOKEN)) fail(401, "Password pengujian tidak sesuai.");
        const response = json({ authenticated: true });
        response.headers.set("Set-Cookie", `${SESSION_COOKIE}=${await createSession(env)}; Path=/; Max-Age=7200; HttpOnly; Secure; SameSite=Lax`);
        return response;
      }
      if (request.method === "DELETE") {
        const response = json({ authenticated: false });
        response.headers.set("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
        return response;
      }
      fail(405, "Method tidak diizinkan.");
    }
    if (url.pathname === "/return") {
      if (request.method !== "GET") fail(405, "Method tidak diizinkan.");
      const invoice = url.searchParams.get("invoice");
      if (!INVOICE_PATTERN.test(invoice || "")) fail(404, "Pesanan tidak ditemukan.");
      const order = await getOrder(env, invoice);
      if (!order) fail(404, "Pesanan tidak ditemukan.");
      let callback;
      try {
        callback = JSON.parse(order.request_body)?.order?.callback_url;
      } catch {
      }
      if (callback !== `${baseUrl(env)}/return?invoice=${invoice}`) fail(404, "Pesanan tidak ditemukan.");
      return Response.redirect(`http://localhost:3000/doku-sandbox-status?invoice=${invoice}`, 302);
    }
    if (!url.pathname.startsWith("/api/")) {
      if (!["GET", "HEAD"].includes(request.method)) fail(405, "Method tidak diizinkan.");
      return env.ASSETS.fetch(request);
    }
    await authorize(request, env);
    if (url.pathname === "/api/catalog" && request.method === "GET") return json({ catalog: CATALOG, configured: configReady(env) });
    if (!configReady(env)) fail(503, "Isi Client ID dan Secret Key sandbox terlebih dahulu.");
    if (url.pathname === "/api/checkout" && request.method === "POST") {
      const input = await body(request);
      let checkout;
      try {
        checkout = validateCheckout(input);
      } catch (error) {
        fail(400, error.message);
      }
      const origin = baseUrl(env);
      const fingerprint = await digest(JSON.stringify(checkout));
      const invoice = createInvoice(checkout.items);
      const requestId = crypto.randomUUID();
      const callback = checkout.returnToLocal ? `${origin}/return?invoice=${invoice}` : `${origin}/?invoice=${invoice}`;
      const serialized = JSON.stringify({
        order: {
          amount: checkout.amount,
          invoice_number: invoice,
          currency: "IDR",
          language: "ID",
          callback_url: callback,
          callback_url_cancel: callback,
          callback_url_result: callback,
          auto_redirect: true,
          line_items: checkout.items
        },
        payment: { payment_due_date: 60, payment_method_types: ["QRIS"] },
        customer: checkout.customer,
        additional_info: { override_notification_url: `${origin}/api/doku/notifications` }
      });
      await env.DB.prepare(`INSERT OR IGNORE INTO sandbox_orders
        (invoice, idempotency_key, fingerprint, request_id, request_body, amount, items_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        invoice,
        input.idempotency_key,
        fingerprint,
        requestId,
        serialized,
        checkout.amount,
        JSON.stringify(checkout.items.map((item) => ({ ...item, gift_id_format: 2 }))),
        now2(),
        now2()
      ).run();
      const order = await env.DB.prepare("SELECT * FROM sandbox_orders WHERE idempotency_key = ?").bind(input.idempotency_key).first();
      if (order.fingerprint !== fingerprint) fail(409, "Permintaan ini sudah digunakan untuk checkout berbeda.");
      if (order.payment_url || order.status !== "pending") return json(await viewOrder(env, order));
      const lease = await env.DB.prepare(`UPDATE sandbox_orders SET checkout_lock_until = ?
        WHERE invoice = ? AND payment_url IS NULL AND checkout_lock_until <= ?`).bind(now2() + 30, order.invoice, now2()).run();
      if (!changes2(lease)) fail(409, "Checkout sedang diproses. Coba lagi sebentar.");
      try {
        const result = await dokuRequest(env, "/checkout/v1/payment", { body: order.request_body, requestId: order.request_id }, fetchImpl);
        const paymentUrl = result.data?.response?.payment?.url;
        if (!result.ok && result.status !== 409 || !validatePaymentUrl(paymentUrl)) {
          const code = result.data?.error?.code || result.data?.error?.type || result.data?.response_code || "";
          const safeCode = /^[a-zA-Z0-9_.-]{1,100}$/.test(String(code)) ? String(code) : "unavailable";
          let returnedHost = "none";
          try {
            returnedHost = new URL(paymentUrl).hostname;
          } catch {
          }
          console.warn(
            "DOKU sandbox response:",
            result.status,
            "code:",
            safeCode,
            "fields:",
            Object.keys(result.data || {}).join(","),
            "payment host:",
            returnedHost,
            "request id:",
            order.request_id
          );
          if (result.status >= 500) {
            fail(502, `Server DOKU sandbox membalas HTTP ${result.status} (${safeCode}). Link pembayaran belum tersedia. Coba lagi nanti; jika berulang, laporkan ke dukungan DOKU.`);
          }
          fail(502, `DOKU belum memberikan link sandbox yang valid (HTTP ${result.status}, ${safeCode}). Periksa kredensial dan log dashboard DOKU; ulangi checkout yang sama.`);
        }
        await env.DB.prepare("UPDATE sandbox_orders SET payment_url = ?, updated_at = ? WHERE invoice = ?").bind(paymentUrl, now2(), order.invoice).run();
        return json(await viewOrder(env, await getOrder(env, order.invoice)), 201);
      } finally {
        await env.DB.prepare("UPDATE sandbox_orders SET checkout_lock_until = 0 WHERE invoice = ?").bind(order.invoice).run();
      }
    }
    const match = url.pathname.match(/^\/api\/orders\/([^/]+)(\/(?:reconcile|fulfill))?$/);
    if (match) {
      if (!INVOICE_PATTERN.test(match[1])) fail(404, "Pesanan tidak ditemukan.");
      const order = await getOrder(env, match[1]);
      if (!order) fail(404, "Pesanan tidak ditemukan.");
      if (!match[2] && request.method === "GET") return json(await viewOrder(env, order));
      if (match[2] === "/reconcile" && request.method === "POST") {
        if (now2() - order.created_at < 60) fail(429, "Tunggu minimal 60 detik sejak checkout dibuat.");
        const lease = await env.DB.prepare(`UPDATE sandbox_orders SET check_lock_until = ? WHERE invoice = ? AND check_lock_until <= ?`).bind(now2() + 60, order.invoice, now2()).run();
        if (!changes2(lease)) fail(429, "Pengecekan DOKU maksimal satu kali per menit.");
        const result = await dokuRequest(env, `/orders/v1/status/${order.invoice}`, {}, fetchImpl);
        if (!result.ok) fail(502, "Status DOKU belum tersedia. Coba kembali nanti.");
        const eventId = `check:${crypto.randomUUID()}`;
        await applyPayment(env, order.invoice, result.data, eventId, "check-status", await digest(JSON.stringify(result.data)));
        const updated = await getOrder(env, order.invoice);
        if (updated?.status === "paid") {
          const fulfillment = await ensureFulfillment(env, updated);
          if (fulfillment?.some((item) => item.status === "pending")) ctx?.waitUntil(runFulfillment(env, order.invoice, fetchImpl));
        }
        return json(await viewOrder(env, updated));
      }
      if (match[2] === "/fulfill" && request.method === "POST") {
        if (order.status !== "paid") fail(409, "Pembayaran belum terverifikasi paid.");
        await runFulfillment(env, order.invoice, fetchImpl);
        return json(await viewOrder(env, await getOrder(env, order.invoice)));
      }
      fail(405, "Method tidak diizinkan.");
    }
    fail(404, "Endpoint tidak tersedia.");
  }
  __name(route, "route");
  return { async fetch(request, env, ctx) {
    let response;
    try {
      response = await route(request, env, ctx);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(
        "Sandbox operation failed:",
        error.name,
        String(error.stack || "").split("\n").slice(1, 5).join("\n")
      );
      response = json({ error: error instanceof HttpError ? error.message : "Operasi sandbox gagal. Periksa konfigurasi dan database." }, error.status || 500);
    }
    response = new Response(response.body, response);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    return response;
  }, async scheduled(_controller, env) {
    await runPendingFulfillments(env, fetchImpl);
  } };
}
__name(createWorker, "createWorker");
var index_default = createWorker();
export {
  applyPayment,
  configReady,
  createWorker,
  index_default as default
};
//# sourceMappingURL=index.js.map
