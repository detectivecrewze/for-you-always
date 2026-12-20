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
  const allowed = ["items", "customer", "idempotency_key"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("Harga dan invoice ditentukan server.");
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
    customer: { name: customer.name.trim(), email: customer.email.trim(), phone }
  };
}
__name(validateCheckout, "validateCheckout");

// src/doku.mjs
var API_ORIGIN = "https://api.doku.com";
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
  if (env.DOKU_ENV !== "production") throw new Error("Production environment required");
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
    return url.protocol === "https:" && url.hostname.endsWith(".doku.com") && !["sandbox.doku.com", "staging.doku.com", "api-sandbox.doku.com"].includes(url.hostname) && !url.username && !url.password && (!url.port || url.port === "443");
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
function generatorReady(productId, env) {
  const product = productId.replace(/^(?:unbox_|giftbox_)/, "").replace(/_dfy$/, "");
  const requirements = {
    letter: ["LEGACY_GENERATOR_SECRET", "LETTER_WORKER"],
    voices: ["LEGACY_GENERATOR_SECRET", "VOICES_WORKER"],
    arcade: ["LEGACY_GENERATOR_SECRET", "ARCADE_WORKER"],
    retro: ["LEGACY_GENERATOR_SECRET", "RETRO_WORKER"],
    wrapped: ["WRAPPED_GENERATOR_SECRET", "WRAPPED_WORKER"],
    birthday: ["SNOOPY_GENERATOR_SECRET", "SNOOPY_WORKER"],
    storybook: ["STORYBOOK_GENERATOR_SECRET", "STORYBOOK_WORKER"],
    sorry: ["SORRY_GENERATOR_SECRET", "SORRY_WORKER"],
    plan: ["THE_PLAN_INGEST_SECRET", "THE_PLAN_WORKER"],
    "izin-main": ["IZIN_MAIN_INGEST_SECRET", "IZIN_MAIN_WORKER"],
    "confession-page": ["CRUSH_NOTE_INGEST_SECRET", "CRUSH_NOTE_WORKER"],
    mixtape: ["MIXTAPE_GENERATOR_SECRET"],
    invitation: ["INVITATION_GENERATOR_SECRET"],
    loves: ["LOVES_GENERATOR_SECRET"]
  }[product];
  return Boolean(requirements?.every((key) => key.endsWith("_WORKER") ? typeof env[key]?.fetch === "function" : typeof env[key] === "string" && env[key].length > 0));
}
__name(generatorReady, "generatorReady");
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
  const product = productId.replace(/^(?:unbox_|giftbox_)/, "").replace(/_dfy$/, "");
  const orderId = invoice;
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
      "confession-page": ["crush-note-api.aldoramadhan16.workers.dev", env.CRUSH_NOTE_INGEST_SECRET, env.CRUSH_NOTE_WORKER]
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
    const targetId = giftIdFormat === 2 ? `gift-${invoice.toLowerCase().replace(/^order-/, "")}` : `gift-doku-${invoice.toLowerCase()}`;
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
  return String(error?.message || error || "DOKU fulfillment failed").replace(/[\r\n\t]+/g, " ").slice(0, 180);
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
async function fulfillmentRow(env, invoice, productId) {
  return env.DB.prepare("SELECT * FROM doku_fulfillment_items WHERE invoice = ? AND product_id = ?").bind(invoice, productId).first();
}
__name(fulfillmentRow, "fulfillmentRow");
async function fulfillmentRows(env, invoice) {
  const result = await env.DB.prepare("SELECT * FROM doku_fulfillment_items WHERE invoice = ? ORDER BY product_id").bind(invoice).all();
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
    await env.DB.prepare(`INSERT OR IGNORE INTO doku_fulfillment_items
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
  const physical = rows.length === 1 && rows[0].product_id.startsWith("unbox_");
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
  const headline = doneForYou ? "Pesananmu sudah kami terima." : physical ? "Gift box kamu sedang disiapkan." : rows.length > 1 ? "Semua gift kamu sudah siap." : "Gift kamu sudah siap.";
  const guidance = doneForYou ? "Kirim bahan melalui tombol di bawah agar tim kami dapat mulai merangkai gift kamu." : physical ? "Buka Studio untuk menyiapkan gift digitalmu. Kami juga sedang menyiapkan box fisiknya." : "Buka Studio untuk mulai menyusun gift personalmu.";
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
    </div>
  </body></html>`;
}
__name(emailHtml, "emailHtml");
async function sendEmail(order, rows, env, fetchImpl) {
  const customer = customerFromOrder(order);
  const email = String(customer.email || "").trim().toLowerCase();
  if (!env.RESEND_API_KEY) return { status: "disabled", error: "RESEND_API_KEY belum dikonfigurasi" };
  const statusUrl = `${String(env.STOREFRONT_ORIGIN).replace(/\/$/, "")}/order-status?order_id=${encodeURIComponent(order.invoice)}`;
  const orderItems = JSON.parse(order.items_json);
  const doneForYou = rows.length === 1 && rows[0].product_id.endsWith("_dfy");
  const idempotencyKey = rows.length === 1 && orderItems.length === 1 ? `doku-${order.invoice}-${rows[0].product_id}-access` : `doku-${order.invoice}-bundle-access`;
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
    const claim = await env.DB.prepare(`UPDATE doku_fulfillment_items
      SET status = 'processing', attempts = attempts + 1, locked_until = ?, updated_at = ?
      WHERE invoice = ? AND product_id = ? AND (status = 'pending' OR (status = 'processing' AND locked_until <= ? AND attempts = 0))`).bind(now() + 120, now(), invoice, productId, now()).run();
    if (changes(claim)) {
      try {
        const result = await createProject(order, productId, env, fetchImpl);
        await env.DB.prepare(`UPDATE doku_fulfillment_items SET status = 'ready', locked_until = 0,
          project_id = ?, studio_url = ?, gift_url = ?, last_error = NULL, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(result.projectId, result.studioUrl, result.giftUrl, now(), invoice, productId).run();
      } catch (error) {
        await env.DB.prepare(`UPDATE doku_fulfillment_items SET status = 'needs_review', locked_until = 0,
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
  const claim = await env.DB.prepare(`UPDATE doku_fulfillment_items SET email_status = 'sending',
    email_attempts = email_attempts + 1, email_locked_until = ?, updated_at = ?
    WHERE invoice = ? AND product_id = ? AND (email_status IN ('pending','failed','blocked','disabled')
    OR (email_status = 'sending' AND email_locked_until <= ?))`).bind(now() + 120, now(), order.invoice, coordinator.product_id, now()).run();
  if (!changes(claim)) return;
  try {
    const result = await sendEmail(order, unsent, env, fetchImpl);
    await env.DB.prepare(`UPDATE doku_fulfillment_items SET email_status = ?, email_locked_until = 0,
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
    await env.DB.prepare(`UPDATE doku_fulfillment_items SET email_status = 'failed', email_locked_until = 0,
      last_error = ?, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(safeError(error), now(), order.invoice, coordinator.product_id).run();
  }
}
__name(sendOrderEmail, "sendOrderEmail");
async function runFulfillment(env, invoice, fetchImpl = fetch) {
  const order = await env.DB.prepare("SELECT * FROM doku_orders WHERE invoice = ?").bind(invoice).first();
  if (!order) throw new Error("Invoice tidak ditemukan");
  if (order.status !== "paid") return null;
  const rows = await ensureFulfillment(env, order);
  for (const row of rows) await runItem(env, order, row.product_id, fetchImpl);
  await sendOrderEmail(env, order, fetchImpl);
  const finished = await fulfillmentRows(env, invoice);
  const ready = finished.length > 0 && finished.every((row) => row.status === "ready");
  const links = Object.fromEntries(finished.filter((row) => !row.product_id.endsWith("_dfy") && row.studio_url).map((row) => [row.product_id, row.studio_url]));
  const magicLink = ready ? finished.length === 1 ? Object.values(links)[0] || "" : JSON.stringify(links) : "";
  const isDfy = finished.length === 1 && finished[0].product_id.endsWith("_dfy");
  const isPlan = finished.length === 1 && finished[0].product_id === "plan";
  await env.DB.prepare(`UPDATE orders SET magic_link = ?, fulfillment_status = ?, customization_status = ?
    WHERE order_id = ?`).bind(
    magicLink,
    ready ? "ready" : "pending",
    isDfy ? "pending_materials" : isPlan ? "waiting_form" : ready ? "ready" : "pending",
    invoice
  ).run();
  return finished;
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
  const rows = await env.DB.prepare(`SELECT DISTINCT invoice FROM doku_fulfillment_items
    WHERE status = 'pending' OR (status = 'ready' AND
      (email_status IN ('pending','failed') OR (email_status = 'sending' AND email_locked_until <= ?)))
    ORDER BY updated_at LIMIT 5`).bind(now()).all();
  for (const row of rows.results || []) await runFulfillment(env, row.invoice, fetchImpl);
}
__name(runPendingFulfillments, "runPendingFulfillments");

// src/physical.mjs
var BOX_PRICES = Object.freeze({
  kraft: Object.freeze({ loves: 9e4, birthday: 85e3, letter: 8e4, voices: 8e4 }),
  hardbox: Object.freeze({ loves: 15e4, birthday: 14e4, letter: 13e4, voices: 13e4 })
});
function fromBase64Url(value) {
  return atob(value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "="));
}
__name(fromBase64Url, "fromBase64Url");
async function verifyQuote(token, secret) {
  if (!secret || secret.length < 32 || typeof token !== "string" || token.length > 3e3 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error("Bukti ongkir belum tersedia.");
  const [payload, mac] = token.split(".");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expected = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload)
  )))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  if (!equal(mac, expected)) throw new Error("Bukti ongkir tidak valid.");
  let quote;
  try {
    quote = JSON.parse(fromBase64Url(payload));
  } catch {
    throw new Error("Bukti ongkir tidak valid.");
  }
  if (!Number.isSafeInteger(quote.expires) || quote.expires < Math.floor(Date.now() / 1e3))
    throw new Error("Bukti ongkir sudah kedaluwarsa. Hitung ulang ongkir.");
  return quote;
}
__name(verifyQuote, "verifyQuote");
async function validatePhysicalCheckout(input, secret) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !["idempotency_key", "items", "customer", "shipping"].includes(key)))
    throw new Error("Data checkout fisik tidak valid.");
  if (!Array.isArray(input.items) || input.items.length !== 1 || input.items[0]?.quantity !== 1)
    throw new Error("The Gift Box hanya dapat dibeli sendiri.");
  const productId = input.items[0].id;
  if (!/^unbox_(loves|birthday|letter|voices)$/.test(productId || ""))
    throw new Error("Pilihan gift box tidak valid.");
  const shipping = input.shipping;
  if (!shipping || typeof shipping !== "object" || Array.isArray(shipping) || Object.keys(shipping).some((key) => ![
    "quote",
    "recipient_name",
    "recipient_phone",
    "address",
    "village",
    "district",
    "city",
    "province",
    "postal_code"
  ].includes(key)))
    throw new Error("Alamat pengiriman tidak valid.");
  for (const field of ["recipient_name", "recipient_phone", "address", "district", "city", "province", "postal_code"]) {
    if (typeof shipping[field] !== "string" || !shipping[field].trim() || shipping[field].length > 250)
      throw new Error("Lengkapi alamat pengiriman.");
  }
  if (!/^\d{5}$/.test(shipping.postal_code)) throw new Error("Kode pos tidak valid.");
  const quote = await verifyQuote(shipping.quote, secret);
  const baseId = productId.slice("unbox_".length);
  const boxPrice = BOX_PRICES[quote.box_type]?.[baseId];
  if (!boxPrice || quote.product_id !== productId || quote.box_price !== boxPrice || quote.city !== shipping.city || quote.province !== shipping.province || quote.postal_code !== shipping.postal_code || !Number.isSafeInteger(quote.shipping_cost) || quote.shipping_cost < 0 || quote.shipping_cost > 2e5 || typeof quote.courier !== "string" || !quote.courier)
    throw new Error("Pilihan box atau ongkir tidak sesuai. Hitung ulang ongkir.");
  const digital = validateCheckout({
    idempotency_key: input.idempotency_key,
    items: [{ id: baseId, quantity: 1 }],
    customer: input.customer
  });
  const details = {
    box_type: quote.box_type,
    recipient_name: shipping.recipient_name.trim(),
    recipient_phone: shipping.recipient_phone.trim(),
    address: shipping.address.trim(),
    village: String(shipping.village || "").trim(),
    district: shipping.district.trim(),
    city: shipping.city.trim(),
    province: shipping.province.trim(),
    postal_code: shipping.postal_code,
    courier: quote.courier,
    shipping_cost: quote.shipping_cost,
    shipping_estimate: quote.estimate || ""
  };
  return {
    items: [{
      id: productId,
      name: `The Gift Box + ${digital.items[0].name}`,
      quantity: 1,
      price: boxPrice
    }],
    amount: boxPrice + quote.shipping_cost,
    customer: digital.customer,
    shipping: details
  };
}
__name(validatePhysicalCheckout, "validatePhysicalCheckout");

// src/invoice.mjs
var INVOICE_PATTERN = /^(?:FYADK[0-9A-F]{24}|ORDER-[A-Z]{3,8}-[0-9]{13}[0-9A-F]{3})$/;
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
  const id = items.length === 1 ? items[0].id.replace(/^unbox_/, "").replace(/_dfy$/, "") : "bundle";
  const code = items.length === 1 && items[0].id.startsWith("unbox_") ? "GIFTBOX" : id === "bundle" ? "BUNDLE" : CODES[id];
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
var getOrder = /* @__PURE__ */ __name((env, invoice) => env.DB.prepare("SELECT * FROM doku_orders WHERE invoice = ?").bind(invoice).first(), "getOrder");
function configReady(env) {
  return Boolean(env.DOKU_ENV === "production" && env.DOKU_CLIENT_ID?.trim() && env.DOKU_SECRET_KEY?.trim() && !/[*…]/.test(env.DOKU_SECRET_KEY) && env.STOREFRONT_ACCESS_TOKEN?.length >= 32 && env.RESEND_API_KEY?.trim());
}
__name(configReady, "configReady");
function origin(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(503, `${name} belum valid.`);
  }
  const isHttpsOrigin = url.protocol === "https:" && !url.port;
  const isLocalStorefront = name === "STOREFRONT_ORIGIN" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "3000";
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || !isHttpsOrigin && !isLocalStorefront) {
    fail(503, `${name} harus origin HTTPS atau localhost pengujian.`);
  }
  return url.origin;
}
__name(origin, "origin");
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
function authorize(request, env) {
  if (!env.STOREFRONT_ACCESS_TOKEN || env.STOREFRONT_ACCESS_TOKEN.length < 32)
    fail(503, "Akses storefront belum dikonfigurasi.");
  if (!equal(request.headers.get("Authorization"), `Bearer ${env.STOREFRONT_ACCESS_TOKEN}`))
    fail(401, "Tidak diizinkan.");
}
__name(authorize, "authorize");
async function viewOrder(env, order) {
  const receipt = await env.DB.prepare("SELECT kind FROM doku_receipts WHERE invoice = ?").bind(order.invoice).first();
  const fulfillment = await fulfillmentView(env, order.invoice);
  return {
    invoice: order.invoice,
    amount: order.amount,
    items: JSON.parse(order.items_json),
    status: order.status,
    payment_url: order.payment_url,
    created_at: order.created_at,
    shipping: order.shipping_json ? JSON.parse(order.shipping_json) : null,
    environment: "production",
    receipt: receipt?.kind || null,
    fulfillment,
    email_delivery: fulfillment.email_status
  };
}
__name(viewOrder, "viewOrder");
async function applyPayment(env, invoice, payload, eventId, source, bodyHash) {
  const order = await getOrder(env, invoice);
  if (!order) fail(404, "Invoice tidak ditemukan.");
  if (payload?.order?.invoice_number !== invoice || Number(payload?.order?.amount) !== order.amount || !Number.isFinite(Number(payload?.order?.amount))) fail(400, "Invoice atau nominal pembayaran tidak sesuai.");
  const previous = await env.DB.prepare("SELECT body_hash FROM doku_events WHERE event_id = ?").bind(eventId).first();
  if (previous) {
    if (previous.body_hash !== bodyHash) fail(409, "Event ID sudah digunakan dengan data berbeda.");
    return;
  }
  const providerStatus = payload?.transaction?.status;
  const next = providerStatus === "SUCCESS" ? "paid" : providerStatus === "REFUNDED" ? "refunded" : providerStatus === "EXPIRED" || payload?.order?.status === "ORDER_EXPIRED" ? "expired" : null;
  const statements = [env.DB.prepare(`INSERT OR IGNORE INTO doku_events
    (event_id, invoice, body_hash, provider_status, source, received_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(eventId, invoice, bodyHash, String(providerStatus || "UNKNOWN"), source, now2())];
  if (next) {
    const predicate = next === "paid" ? "status IN ('pending', 'expired')" : next === "refunded" ? "status IN ('paid', 'refunded')" : "status = 'pending'";
    statements.push(env.DB.prepare(`UPDATE doku_orders SET status = ?, updated_at = ? WHERE invoice = ? AND ${predicate}`).bind(next, now2(), invoice));
    if (next === "paid") {
      statements.push(env.DB.prepare(`INSERT OR IGNORE INTO doku_receipts (invoice, created_at)
        SELECT invoice, ? FROM doku_orders WHERE invoice = ? AND status = 'paid'`).bind(now2(), invoice));
      statements.push(env.DB.prepare(`UPDATE orders SET status = 'success' WHERE order_id = ?
        AND status IN ('pending','expired')`).bind(invoice));
      if (order.shipping_json && !order.inventory_deducted) {
        const shipping = JSON.parse(order.shipping_json);
        const inventoryId = shipping.box_type === "kraft" ? "the-gift-box-kraft" : "the-gift-box";
        statements.push(env.DB.prepare(`UPDATE inventory SET stock = MAX(0, stock - 1),
          updated_at = CURRENT_TIMESTAMP WHERE product_id = ? AND stock > 0
          AND EXISTS (SELECT 1 FROM doku_orders WHERE invoice = ? AND inventory_deducted = 0
          AND status = 'paid')`).bind(inventoryId, invoice));
        statements.push(env.DB.prepare(`UPDATE doku_orders SET inventory_deducted = 1
          WHERE invoice = ? AND inventory_deducted = 0`).bind(invoice));
      }
    } else if (next === "expired") {
      statements.push(env.DB.prepare(`UPDATE orders SET status = 'expired'
        WHERE order_id = ? AND status = 'pending'`).bind(invoice));
    } else if (next === "refunded") {
      statements.push(env.DB.prepare(`UPDATE orders SET status = 'refunded'
        WHERE order_id = ? AND status = 'success'`).bind(invoice));
    }
  }
  await env.DB.batch(statements);
}
__name(applyPayment, "applyPayment");
async function reconcileOrder(env, order, fetchImpl, lockSeconds = 60) {
  const lease = await env.DB.prepare(`UPDATE doku_orders SET check_lock_until = ?
    WHERE invoice = ? AND status = 'pending' AND check_lock_until <= ?`).bind(now2() + lockSeconds, order.invoice, now2()).run();
  if (!changes2(lease)) return getOrder(env, order.invoice);
  const result = await dokuRequest(env, `/orders/v1/status/${order.invoice}`, {}, fetchImpl);
  if (!result.ok) return getOrder(env, order.invoice);
  const serialized = JSON.stringify(result.data);
  await applyPayment(
    env,
    order.invoice,
    result.data,
    `check:${crypto.randomUUID()}`,
    "check-status",
    await digest(serialized)
  );
  return getOrder(env, order.invoice);
}
__name(reconcileOrder, "reconcileOrder");
async function fulfillIfPaid(env, order, fetchImpl, ctx, wait = false) {
  if (order?.status !== "paid") return;
  const fulfillment = await ensureFulfillment(env, order);
  if (!fulfillment?.some((item) => item.status === "pending")) return;
  const work = runFulfillment(env, order.invoice, fetchImpl);
  if (wait) await work;
  else ctx?.waitUntil(work);
}
__name(fulfillIfPaid, "fulfillIfPaid");
async function reconcilePendingOrders(env, fetchImpl) {
  const pending = await env.DB.prepare(`SELECT * FROM doku_orders
    WHERE status = 'pending' AND created_at <= ? AND created_at >= ?
      AND check_lock_until <= ? ORDER BY created_at LIMIT 10`).bind(now2() - 30, now2() - 86400, now2()).all();
  for (const order of pending.results || []) {
    try {
      const updated = await reconcileOrder(env, order, fetchImpl, 300);
      await fulfillIfPaid(env, updated, fetchImpl, null, true);
    } catch (error) {
      console.warn("DOKU reconciliation failed:", error?.name || "Error");
    }
  }
}
__name(reconcilePendingOrders, "reconcilePendingOrders");
function createWorker(fetchImpl = fetch) {
  async function route(request, env, ctx) {
    const url = new URL(request.url);
    if (env.DOKU_ENV !== "production") fail(503, "Gateway production belum dikonfigurasi.");
    if (url.pathname === "/api/health" && request.method === "GET") return json({ environment: "production", configured: configReady(env) });
    if (url.pathname === "/api/doku/notifications") {
      if (request.method !== "POST") fail(405, "Method tidak diizinkan.");
      if (!configReady(env)) fail(503, "Gateway belum siap.");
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
      if (!INVOICE_PATTERN.test(invoice || "")) fail(400, "Invoice bukan milik gateway ini.");
      await applyPayment(env, invoice, payload, `notify:${request.headers.get("Request-Id")}`, "notification", await digest(raw));
      const order = await getOrder(env, invoice);
      if (order?.status === "paid") {
        const fulfillment = await ensureFulfillment(env, order);
        if (fulfillment?.some((item) => item.status === "pending")) ctx?.waitUntil(runFulfillment(env, invoice, fetchImpl));
      }
      return json({ received: true });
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
      if (callback !== `${origin(env.PUBLIC_BASE_URL, "PUBLIC_BASE_URL")}/return?invoice=${invoice}`)
        fail(404, "Pesanan tidak ditemukan.");
      if (order.status === "pending" && configReady(env)) {
        try {
          const updated = await reconcileOrder(env, order, fetchImpl, 60);
          await fulfillIfPaid(env, updated, fetchImpl, ctx);
        } catch (error) {
          console.warn("DOKU return reconciliation failed:", error?.name || "Error");
        }
      }
      const storefront = origin(env.STOREFRONT_ORIGIN, "STOREFRONT_ORIGIN");
      return Response.redirect(`${storefront}/order-status?order_id=${invoice}`, 302);
    }
    if (!url.pathname.startsWith("/api/")) fail(404, "Endpoint tidak tersedia.");
    authorize(request, env);
    if (!configReady(env)) fail(503, "Client ID atau Secret Key live belum tersedia.");
    if (url.pathname === "/api/checkout" && request.method === "POST") {
      const input = await body(request);
      let checkout;
      try {
        checkout = input?.shipping ? await validatePhysicalCheckout(input, env.SHIPPING_QUOTE_SECRET) : validateCheckout(input);
      } catch (error) {
        fail(400, error.message);
      }
      if (checkout.items.some((item) => !generatorReady(item.id, env))) {
        fail(503, "Studio untuk produk ini belum siap di gateway DOKU. Coba lagi nanti.");
      }
      if (checkout.shipping) {
        const inventoryId = checkout.shipping.box_type === "kraft" ? "the-gift-box-kraft" : "the-gift-box";
        const stock = await env.DB.prepare("SELECT stock FROM inventory WHERE product_id = ?").bind(inventoryId).first();
        if (!stock || Number(stock.stock) <= 0) fail(409, "Stok The Gift Box saat ini habis.");
      }
      const workerOrigin = origin(env.PUBLIC_BASE_URL, "PUBLIC_BASE_URL");
      const fingerprint = await digest(JSON.stringify(checkout));
      const invoice = createInvoice(checkout.items);
      const requestId = crypto.randomUUID();
      const callback = `${workerOrigin}/return?invoice=${invoice}`;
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
          line_items: checkout.shipping ? [
            ...checkout.items,
            {
              id: "shipping-rate",
              name: "Ongkos kirim",
              quantity: 1,
              price: checkout.shipping.shipping_cost
            }
          ] : checkout.items
        },
        payment: { payment_due_date: 60 },
        customer: checkout.customer,
        additional_info: { override_notification_url: `${workerOrigin}/api/doku/notifications` }
      });
      await env.DB.prepare(`INSERT OR IGNORE INTO doku_orders
        (invoice, idempotency_key, fingerprint, request_id, request_body, amount, items_json,
          shipping_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        invoice,
        input.idempotency_key,
        fingerprint,
        requestId,
        serialized,
        checkout.amount,
        JSON.stringify(checkout.items.map((item) => ({ ...item, gift_id_format: 2 }))),
        checkout.shipping ? JSON.stringify(checkout.shipping) : null,
        now2(),
        now2()
      ).run();
      const order = await env.DB.prepare("SELECT * FROM doku_orders WHERE idempotency_key = ?").bind(input.idempotency_key).first();
      if (order.fingerprint !== fingerprint) fail(409, "Permintaan ini sudah digunakan untuk checkout berbeda.");
      await env.DB.prepare(`INSERT OR IGNORE INTO orders
        (id, order_id, status, gross_amount, customer_email, customer_phone, customer_name,
          product_id, magic_link, shipping_details, fulfillment_status, txn_id)
        VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, '', ?, 'pending', ?)`).bind(
        order.invoice,
        order.invoice,
        order.amount,
        checkout.customer.email,
        checkout.customer.phone,
        checkout.customer.name,
        checkout.items.map((item) => item.id).join(","),
        checkout.shipping ? JSON.stringify(checkout.shipping) : null,
        order.invoice
      ).run();
      if (order.payment_url || order.status !== "pending") return json(await viewOrder(env, order));
      const lease = await env.DB.prepare(`UPDATE doku_orders SET checkout_lock_until = ?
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
            "DOKU live response:",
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
            fail(502, `Server DOKU membalas HTTP ${result.status} (${safeCode}). Link pembayaran belum tersedia. Coba lagi nanti.`);
          }
          fail(502, `DOKU belum memberikan link live yang valid (HTTP ${result.status}, ${safeCode}). Periksa kredensial dan dashboard DOKU.`);
        }
        await env.DB.prepare("UPDATE doku_orders SET payment_url = ?, updated_at = ? WHERE invoice = ?").bind(paymentUrl, now2(), order.invoice).run();
        return json(await viewOrder(env, await getOrder(env, order.invoice)), 201);
      } finally {
        await env.DB.prepare("UPDATE doku_orders SET checkout_lock_until = 0 WHERE invoice = ?").bind(order.invoice).run();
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
        if (order.check_lock_until > now2()) fail(429, "Pengecekan DOKU maksimal satu kali per menit.");
        const updated = await reconcileOrder(env, order, fetchImpl, 60);
        await fulfillIfPaid(env, updated, fetchImpl, ctx);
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
        "DOKU production operation failed:",
        error.name,
        String(error.stack || "").split("\n").slice(1, 5).join("\n")
      );
      response = json({ error: error instanceof HttpError ? error.message : "Gateway DOKU gagal memproses permintaan." }, error.status || 500);
    }
    response = new Response(response.body, response);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    return response;
  }, async scheduled(_controller, env) {
    await reconcilePendingOrders(env, fetchImpl);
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
