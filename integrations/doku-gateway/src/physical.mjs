import { __name } from './helpers.mjs';
import { equal } from './doku.mjs';
import { validateCheckout } from './catalog.mjs';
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


export { BOX_PRICES, fromBase64Url, verifyQuote, validatePhysicalCheckout };
