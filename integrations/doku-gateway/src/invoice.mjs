import { __name } from './helpers.mjs';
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


export { INVOICE_PATTERN, CODES, createInvoice };
