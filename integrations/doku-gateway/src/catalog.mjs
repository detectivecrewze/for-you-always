import { __name } from './helpers.mjs';
import {normalizeDelivery} from './letter-delivery.mjs';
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
    if (!item || Object.keys(item).some((key) => !["id", "quantity", "delivery_mode"].includes(key)) || !Object.hasOwn(CATALOG, item.id) || item.quantity !== 1 || seen.has(item.id)) throw new Error("Produk atau jumlah tidak valid.");
    const delivery=normalizeDelivery(item);
    seen.add(item.id);
    return { id: item.id, name: CATALOG[item.id].name, quantity: 1, price: CATALOG[item.id].price, ...(delivery ? {delivery_service:delivery} : {}) };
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
    amount: items.reduce((sum, item) => sum + item.price + (item.delivery_service?.fee || 0), 0),
    customer: { name: customer.name.trim(), email: customer.email.trim(), phone }
  };
}
__name(validateCheckout, "validateCheckout");


export { SELF_SERVICE, DONE_FOR_YOU_IDS, CATALOG, validateCheckout };
