import {deliveryFromItems,providerLineItems} from '../src/letter-delivery.mjs';
import { __name } from './helpers.mjs';
import { digest, dokuRequest, equal, validatePaymentUrl, verifyNotification } from './doku.mjs';
import { ensureFulfillment, fulfillmentView, runFulfillment, retryConfessionFulfillment, runPendingFulfillments } from './fulfillment.mjs';
import { INVOICE_PATTERN, createInvoice } from './invoice.mjs';
import { CATALOG, validateCheckout } from './catalog.mjs';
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
  const fulfillment = await fulfillmentView(env, order.invoice, order.status);
  return {
    invoice: order.invoice,
    amount: order.amount,
    items: JSON.parse(order.items_json),
    delivery_service: deliveryFromItems(JSON.parse(order.items_json),order.status),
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
          line_items: providerLineItems(checkout.items)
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
        JSON.stringify(checkout.items.map((item) => ({ ...item, gift_id_format: 2, ...((env.CONFESSION_FORM_ENABLED==='true'&&item.id==='confession-page_dfy')||(env.LETTER_FORM_ENABLED==='true'&&item.id==='letter_dfy')||(env.SORRY_FORM_ENABLED==='true'&&item.id==='sorry_dfy')||(env.RETRO_FORM_ENABLED==='true'&&item.id==='retro_dfy')||(env.INVITATION_FORM_ENABLED==='true'&&item.id==='invitation_dfy')||(env.BIRTHDAY_FORM_ENABLED==='true'&&item.id==='birthday_dfy')?{intake_mode:'form_v1'}:{}) }))),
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
        await retryConfessionFulfillment(env, order.invoice);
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


export { HttpError, fail, json, now2, changes2, getOrder, SESSION_COOKIE, encoder2, base64url, baseUrl, body, sessionMac, createSession, validSession, authorize, viewOrder };
