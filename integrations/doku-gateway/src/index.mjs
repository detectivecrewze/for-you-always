import { __name } from './helpers.mjs';
import { digest, dokuRequest, equal, validatePaymentUrl, verifyNotification } from './doku.mjs';
import { ensureFulfillment, fulfillmentView, runFulfillment, retryConfessionFulfillment, runPendingFulfillments } from './fulfillment.mjs';
import { INVOICE_PATTERN, createInvoice } from './invoice.mjs';
import { validatePhysicalCheckout } from './physical.mjs';
import { validateCheckout } from './catalog.mjs';
import { generatorReady } from './generators.mjs';
import {deliveryFromItems,providerLineItems} from './letter-delivery.mjs';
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
  const fulfillment = await fulfillmentView(env, order.invoice, order.status);
  return {
    invoice: order.invoice,
    amount: order.amount,
    items: JSON.parse(order.items_json),
    delivery_service: deliveryFromItems(JSON.parse(order.items_json),order.status),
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
          ] : providerLineItems(checkout.items)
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
        JSON.stringify(checkout.items.map((item) => ({ ...item, gift_id_format: 2, ...((env.CONFESSION_FORM_ENABLED==='true'&&item.id==='confession-page_dfy')||(env.LETTER_FORM_ENABLED==='true'&&item.id==='letter_dfy')||(env.SORRY_FORM_ENABLED==='true'&&item.id==='sorry_dfy')||(env.RETRO_FORM_ENABLED==='true'&&item.id==='retro_dfy')||(env.INVITATION_FORM_ENABLED==='true'&&item.id==='invitation_dfy')||(env.BIRTHDAY_FORM_ENABLED==='true'&&item.id==='birthday_dfy')?{intake_mode:'form_v1'}:{}) }))),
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


export { HttpError, fail, json, now2, changes2, getOrder, origin, body, authorize, viewOrder, reconcileOrder, fulfillIfPaid, reconcilePendingOrders };
