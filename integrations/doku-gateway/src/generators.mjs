import {birthdayResult} from './birthday-form.mjs';
import {invitationResult} from '../src/invitation-form.mjs';
import {retroResult} from '../src/retro-form.mjs';
import {sorryResult} from '../src/sorry-form.mjs';
import {letterResult} from './letter-form.mjs';
import {confessionResult} from './confession-form.mjs';
import { __name } from './helpers.mjs';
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
  if(productId==='letter_dfy'&&env.LETTER_FORM_ENABLED==='true')return !!(env.LETTER_DFY_INGEST_SECRET&&typeof env.LETTER_WORKER?.fetch==='function');
  if(productId==='sorry_dfy'&&env.SORRY_FORM_ENABLED==='true')return !!(env.SORRY_DFY_INGEST_SECRET&&typeof env.SORRY_WORKER?.fetch==='function');
  if(productId==='retro_dfy'&&env.RETRO_FORM_ENABLED==='true')return !!(env.RETRO_DFY_INGEST_SECRET&&typeof env.RETRO_DFY_WORKER?.fetch==='function');
  if(productId==='invitation_dfy'&&env.INVITATION_FORM_ENABLED==='true')return !!(env.INVITATION_DFY_INGEST_SECRET&&typeof env.INVITATION_DFY_WORKER?.fetch==='function');
  if(productId==='birthday_dfy'&&env.BIRTHDAY_FORM_ENABLED==='true')return !!(env.BIRTHDAY_DFY_INGEST_SECRET&&typeof (env.BIRTHDAY_DFY_WORKER||env.SNOOPY_WORKER)?.fetch==='function');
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
  if(productId==='sorry_dfy'&&env.SORRY_FORM_ENABLED==='true'){
    const data=await post('https://product.internal/api/dfy/integrations/orders',{orderId,customerName:customer.name,paid:true},env.SORRY_DFY_INGEST_SECRET,fetchImpl,env.SORRY_WORKER);
    return sorryResult(data,env);
  }
  if(productId==='letter_dfy'&&env.LETTER_FORM_ENABLED==='true'){
    const service=env.LETTER_FORM_DELIVERY;
    const data=await post('https://product.internal/dfy/integrations/orders',{operationId:crypto.randomUUID(),orderId,customerName:customer.name,paid:true,...(service?{deliveryService:{mode:service.mode,fee:service.fee,paid:true}}:{})},env.LETTER_DFY_INGEST_SECRET,fetchImpl,env.LETTER_WORKER);
    return letterResult(data,env);
  }
  if(productId==='confession-page_dfy'&&env.CONFESSION_FORM_ENABLED==='true') {
    const data=await post('https://crush-note-api.aldoramadhan16.workers.dev/api/integrations/orders',{
      orderId,fulfillmentMode:'done_for_you',customerName:customer.name,customerEmail:customer.email,customerWhatsapp:customer.phone,locale:'id'
    },env.CRUSH_NOTE_INGEST_SECRET,fetchImpl,env.CRUSH_NOTE_WORKER);
    return confessionResult(data,env);
  }
  if(productId==='retro_dfy'&&env.RETRO_FORM_ENABLED==='true'){
    const data=await post('https://product.internal/api/dfy/integrations/orders',{operationId:crypto.randomUUID(),orderId,customerName:customer.name,product:'retro',mode:'done_for_you'},env.RETRO_DFY_INGEST_SECRET,fetchImpl,env.RETRO_DFY_WORKER);
    return retroResult(data,env);
  }
  if(productId==='invitation_dfy'&&env.INVITATION_FORM_ENABLED==='true'){
    const data=await post('https://product.internal/api/dfy/integrations/orders',{operationId:crypto.randomUUID(),orderId,customerName:customer.name,product:'invitation',mode:'done_for_you'},env.INVITATION_DFY_INGEST_SECRET,fetchImpl,env.INVITATION_DFY_WORKER);
    return invitationResult(data,env);
  }
  if(productId==='birthday_dfy'&&env.BIRTHDAY_FORM_ENABLED==='true'){
    const data=await post('https://product.internal/api/dfy/integrations/orders',{operationId:crypto.randomUUID(),orderId,customerName:customer.name,product:'birthday',mode:'done_for_you'},env.BIRTHDAY_DFY_INGEST_SECRET,fetchImpl,env.BIRTHDAY_DFY_WORKER||env.SNOOPY_WORKER);
    return birthdayResult(data,env);
  }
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


export { originByProduct, safeLink, generatorReady, post, generateGift };
