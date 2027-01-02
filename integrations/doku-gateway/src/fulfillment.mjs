import {birthdayFormAction} from './birthday-form.mjs';
import {invitationFormAction} from '../src/invitation-form.mjs';
import {retroFormAction} from '../src/retro-form.mjs';
import {sorryFormAction} from '../src/sorry-form.mjs';
import {formAction as confessionAction} from './confession-form.mjs';
import {letterFormAction} from './letter-form.mjs';
const formAction=row=>birthdayFormAction(row)||invitationFormAction(row)||retroFormAction(row)||sorryFormAction(row)||letterFormAction(row)||confessionAction(row);
import { __name } from './helpers.mjs';
import {deliveryFromItems,deliveryIntake} from './letter-delivery.mjs';
import { generateGift } from './generators.mjs';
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
function emailHtml({ name, invoice, amount, rows, orderItems, statusUrl }) {
  const doneForYou = rows.length === 1 && rows[0].product_id.endsWith("_dfy");
  const physical = rows.length === 1 && rows[0].product_id.startsWith("unbox_");
  const links = rows.map((row) => {
    const productId = row.product_id;
    const label = orderItems.find((item) => item.id === productId)?.name || productId;
    const delivery=deliveryFromItems(orderItems,'paid');
    const intakeMessage = `Halo For You, Always. Saya sudah membayar layanan Terima Jadi untuk ${productId.replace(/_dfy$/, "")}. Order ID: ${invoice}. Saya siap mengirim bahan yang diperlukan.${deliveryIntake(delivery)}`;
    const form=formAction(row);
    const actionUrl = form ? form.customer_action_url : productId.endsWith("_dfy") ? `https://wa.me/6281936109076?text=${encodeURIComponent(intakeMessage)}` : row.studio_url;
    const actionLabel = form ? (productId==='birthday_dfy'?"Isi form Birthday Scrapbook":productId==='invitation_dfy'?"Isi form Invitation / Rundown":productId==='retro_dfy'?"Isi form Retro Edition":productId==='sorry_dfy'?"Isi form Sorry Letter":productId==='letter_dfy'?"Isi form Letter":"Isi form Confession") : productId.endsWith("_dfy") ? "Kirim bahan via WhatsApp" : "Buka Studio";
    return `<div style="margin:0 0 12px;padding:22px;border:1px solid #e9d9cf;border-radius:18px;background:#fffdf9">
      <p style="margin:0 0 6px;color:#a33b4d;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Kado digital</p>
      <h2 style="margin:0 0 18px;color:#342923;font-family:Georgia,serif;font-size:22px;font-weight:normal">${escapeHtml(label)}</h2>${delivery ? `\n      <p style="font-size:14px;line-height:1.6">Jasa kirim ${escapeHtml(delivery.label)} — Rp10.000 sudah lunas. Lengkapi kontak penerima dan jadwal ${productId==='letter_dfy'&&form?'di form, lalu tunggu konfirmasi admin':'melalui WhatsApp admin'}. Jika jadwal tidak dapat dilayani, pilih jadwal lain atau refund biaya jasa.</p>` : ''}
      <a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#ab3548;color:#fff;text-decoration:none;padding:14px 22px;border-radius:999px;font-size:14px;font-weight:700">${actionLabel} &rarr;</a>
    </div>`;
  }).join("");
  const headline = doneForYou ? "Pesananmu sudah kami terima." : physical ? "Gift box kamu sedang disiapkan." : rows.length > 1 ? "Semua gift kamu sudah siap." : "Gift kamu sudah siap.";
  const hasForm = rows.some(row=>formAction(row));
  const guidance = hasForm ? (rows.some(row=>row.product_id==='birthday_dfy')?"Isi form Birthday Scrapbook melalui tombol di bawah. Pilih tema, tulis pesan sendiri atau minta bantuan tim, unggah foto/video kenangan (minimal 1), lalu pilih lagu atau unggah MP3. Tim mulai merangkai setelah bahan lengkap.":rows.some(row=>row.product_id==='invitation_dfy')?"Isi form Invitation / Rundown melalui tombol di bawah. Pilih ajakan interaktif atau isi rundown harimu sendiri, lalu siapkan nama, pesan, foto dan lagu bila ada. Tim mulai merangkai setelah bahan lengkap.":rows.some(row=>row.product_id==='retro_dfy')?"Isi form Retro Edition melalui tombol di bawah. Siapkan surat atau cerita untuk tim, pilih lagu, dan unggah foto/video Secret Memory bila ada. Tim mulai merangkai setelah bahan lengkap.":rows.some(row=>row.product_id==='sorry_dfy') ? "Isi form Sorry Letter melalui tombol di bawah. Tulis surat sendiri atau ceritakan intinya untuk tim, lalu pilih lagu atau unggah MP3 dan foto cover bila ada. Tim mulai merangkai setelah bahan lengkap." : rows.some(row=>row.product_id==='letter_dfy') ? "Isi form melalui tombol di bawah. Tulis surat sendiri atau berikan cerita untuk tim, lalu unggah foto dan MP3 bila ada. Tim mulai merangkai gift setelah bahan lengkap; bantuan tetap tersedia melalui WhatsApp admin." : "Isi form Confession melalui tombol di bawah. Ceritakan tentang kalian, lalu unggah foto dan MP3 bila ada. Tim mulai merangkai gift setelah bahan lengkap; bantuan tetap tersedia melalui WhatsApp admin.") : doneForYou ? "Kirim bahan melalui tombol di bawah agar tim kami dapat mulai merangkai gift kamu." : physical ? "Buka Studio untuk menyiapkan gift digitalmu. Kami juga sedang menyiapkan box fisiknya." : "Buka Studio untuk mulai menyusun gift personalmu.";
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
          project_id = ?, studio_url = ?, gift_url = ?, ${result.formUrl ? 'form_url = ?, customer_action_type = ?, customer_action_url = ?, fulfillment_mode = ?, ' : ''}last_error = NULL, updated_at = ? WHERE invoice = ? AND product_id = ?`).bind(result.projectId, result.studioUrl, result.giftUrl, ...(result.formUrl?[result.formUrl,'form',result.customerActionUrl,'done_for_you']:[]), now(), invoice, productId).run();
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
  const rows = await env.DB.prepare(`SELECT DISTINCT invoice FROM doku_fulfillment_items
    WHERE status = 'pending' OR (status = 'ready' AND
      (email_status IN ('pending','failed') OR (email_status = 'sending' AND email_locked_until <= ?)))
    ORDER BY updated_at LIMIT 5`).bind(now()).all();
  for (const row of rows.results || []) await runFulfillment(env, row.invoice, fetchImpl);
}
__name(runPendingFulfillments, "runPendingFulfillments");


export { now, changes, safeError, escapeHtml, customerFromOrder, fulfillmentRow, fulfillmentRows, ensureFulfillment, createProject, emailHtml, sendEmail, runItem, sendOrderEmail, runFulfillment, fulfillmentView, runPendingFulfillments };

async function retryConfessionFulfillment(env,invoice){
 const order=await env.DB.prepare('SELECT * FROM doku_orders WHERE invoice = ?').bind(invoice).first();if(!order||order.status!=='paid')return;
 const items=JSON.parse(order.items_json);const formItem=items.find(i=>['confession-page_dfy','letter_dfy','sorry_dfy','retro_dfy','invitation_dfy','birthday_dfy'].includes(i.id)&&i.intake_mode==='form_v1');if(!formItem)return;
 await env.DB.prepare(`UPDATE doku_fulfillment_items SET status='pending', locked_until=0 WHERE invoice=? AND product_id=? AND customer_action_type='form' AND attempts<5 AND ((status='needs_review' AND updated_at<=?) OR (status='processing' AND locked_until<=?))`).bind(invoice,formItem.id,now()-15,now()).run();
}
export {retryConfessionFulfillment};
