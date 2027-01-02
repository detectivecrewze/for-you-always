import {birthdayFormAction} from '../src/birthday-form.mjs';
import {invitationFormAction} from '../src/invitation-form.mjs';
import {retroFormAction} from '../src/retro-form.mjs';
import {sorryFormAction} from '../src/sorry-form.mjs';
import {formAction as confessionAction} from '../src/confession-form.mjs';
import {letterFormAction} from '../src/letter-form.mjs';
const formAction=row=>birthdayFormAction(row)||invitationFormAction(row)||retroFormAction(row)||sorryFormAction(row)||letterFormAction(row)||confessionAction(row);
import {emailHtml} from '../src/fulfillment.mjs';
import { __name } from './helpers.mjs';
import { generateGift } from './generators.mjs';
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
      (invoice, product_id, status, email_status, created_at, updated_at${item.intake_mode==='form_v1'&&['confession-page_dfy','letter_dfy','sorry_dfy','retro_dfy','invitation_dfy','birthday_dfy'].includes(item.id)?', customer_action_type, fulfillment_mode':''})
      VALUES (?, ?, 'pending', 'pending', ?, ?${item.intake_mode==='form_v1'&&['confession-page_dfy','letter_dfy','sorry_dfy','retro_dfy','invitation_dfy','birthday_dfy'].includes(item.id)?", 'form', 'done_for_you'":''})`).bind(order.invoice, item.id, now(), now()).run();
  }
  return fulfillmentRows(env, order.invoice);
}
__name(ensureFulfillment, "ensureFulfillment");
async function createProject(order, productId, env, fetchImpl) {
  const items = JSON.parse(order.items_json);
  const giftIdFormat = items.find((item) => item.id === productId)?.gift_id_format || 1;
  const item=items.find(item=>item.id===productId);
  const scopedEnv=productId==='birthday_dfy'?{...env,BIRTHDAY_FORM_ENABLED:item?.intake_mode==='form_v1'?'true':'false'}:productId==='invitation_dfy'?{...env,INVITATION_FORM_ENABLED:item?.intake_mode==='form_v1'?'true':'false'}:productId==='retro_dfy'?{...env,RETRO_FORM_ENABLED:item?.intake_mode==='form_v1'?'true':'false'}:productId==='sorry_dfy'?{...env,SORRY_FORM_ENABLED:item?.intake_mode==='form_v1'?'true':'false'}:productId==='letter_dfy'?{...env,LETTER_FORM_ENABLED:item?.intake_mode==='form_v1'?'true':'false',LETTER_FORM_DELIVERY:item?.delivery_service||null}:productId==='confession-page_dfy'?{...env,CONFESSION_FORM_ENABLED:item?.intake_mode==='form_v1'?'true':'false'}:env;
  return generateGift(productId, order.invoice, customerFromOrder(order), scopedEnv, fetchImpl, giftIdFormat);
}
__name(createProject, "createProject");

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
          project_id = ?, studio_url = ?, gift_url = ?, ${result.formUrl ? 'form_url = ?, customer_action_type = ?, customer_action_url = ?, fulfillment_mode = ?, ' : ''}last_error = NULL, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(result.projectId, result.studioUrl, result.giftUrl, ...(result.formUrl?[result.formUrl,'form',result.customerActionUrl,'done_for_you']:[]), now(), invoice, productId).run();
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
async function fulfillmentView(env, invoice, paymentStatus) {
  const rows = await fulfillmentRows(env, invoice);
  if (!rows.length) return { status: "not_started", email_status: "not_started" };
  const items = rows.map((row) => ({
    product_id: row.product_id,
    status: row.status,
    attempts: row.attempts,
    studio_url: row.product_id.endsWith("_dfy") ? null : row.studio_url,
    gift_url: row.product_id.endsWith("_dfy") ? null : row.gift_url,
    email_status: row.email_status,
    email_attempts: row.email_attempts,
    ...(paymentStatus==='paid'&&['confession-page_dfy','letter_dfy','sorry_dfy','retro_dfy','invitation_dfy','birthday_dfy'].includes(row.product_id)&&row.customer_action_type==='form' ? {customer_action_type:'form',customer_action_url:null,form_url:null,...(formAction(row)||{})} : {})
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


export { now, changes, safeError, escapeHtml, customerFromOrder, emailAllowed, fulfillmentRow, fulfillmentRows, ensureFulfillment, createProject, emailHtml, sendEmail, runItem, sendOrderEmail, runFulfillment, fulfillmentView, runPendingFulfillments };

async function retryConfessionFulfillment(env,invoice){
 const order=await env.DB.prepare('SELECT * FROM sandbox_orders WHERE invoice = ?').bind(invoice).first();if(!order||order.status!=='paid')return;
 const items=JSON.parse(order.items_json);const formItem=items.find(i=>['confession-page_dfy','letter_dfy','sorry_dfy','retro_dfy','invitation_dfy','birthday_dfy'].includes(i.id)&&i.intake_mode==='form_v1');if(!formItem)return;
 await env.DB.prepare(`UPDATE sandbox_fulfillment_items SET status='pending', locked_until=0 WHERE invoice=? AND product_id=? AND customer_action_type='form' AND attempts<5 AND ((status='needs_review' AND updated_at<=?) OR (status='processing' AND locked_until<=?))`).bind(invoice,formItem.id,now()-15,now()).run();
}
export {retryConfessionFulfillment};
