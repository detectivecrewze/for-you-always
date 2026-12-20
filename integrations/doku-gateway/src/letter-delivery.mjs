export const DELIVERY_FEE = 10000;
export const DELIVERY_LABELS = Object.freeze({anonymous:'Anonymous',courier:'Perantara'});

export function normalizeDelivery(item) {
  if (!Object.hasOwn(item, 'delivery_mode')) return null;
  if (item.id !== 'letter_dfy' || typeof item.delivery_mode !== 'string' || !Object.hasOwn(DELIVERY_LABELS,item.delivery_mode)) {
    throw new Error('Jasa kirim hanya tersedia untuk Letter Terima Jadi. Pilih Anonymous atau Perantara.');
  }
  return {mode:item.delivery_mode, fee:DELIVERY_FEE};
}

export function deliveryFromItems(items, status) {
  if (!Array.isArray(items) || items.length !== 1 || items[0]?.id !== 'letter_dfy') return null;
  const service=items[0].delivery_service;
  if (!service || typeof service.mode !== 'string' || !Object.hasOwn(DELIVERY_LABELS,service.mode) || service.fee !== DELIVERY_FEE) return null;
  return {mode:service.mode,label:DELIVERY_LABELS[service.mode],fee:DELIVERY_FEE,paid:status==='paid'};
}

export function providerLineItems(items) {
  return items.flatMap(({delivery_service, ...item})=>[
    item,
    ...(delivery_service ? [{id:'letter-delivery',name:`Jasa kirim ${DELIVERY_LABELS[delivery_service.mode]}`,quantity:1,price:DELIVERY_FEE}] : []),
  ]);
}

export function deliveryIntake(service) {
  return service ? ` Jasa kirim ${service.label} Rp10.000 sudah termasuk pembayaran (lunas). Saya akan melengkapi kanal/kontak penerima${service.mode==='courier'?', nama pengirim':''}, dan jadwal pengiriman melalui chat ini. Jadwal dikonfirmasi bersama admin.` : '';
}
