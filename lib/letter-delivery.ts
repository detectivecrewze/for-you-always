export type LetterDeliveryMode = "anonymous" | "courier";
export interface LetterDelivery { mode: LetterDeliveryMode; label: string; fee: number; paid: boolean; }
export const LETTER_DELIVERY_FEE = 10000;
export const LETTER_DELIVERY_LABELS: Record<LetterDeliveryMode,string> = {anonymous:"Anonymous",courier:"Perantara"};

// Read only the server-owned snapshot; never infer a service from the order total.
export function readLetterDelivery(items: unknown, status: string): LetterDelivery | null {
    if (!Array.isArray(items) || items.length !== 1 || items[0]?.id !== "letter_dfy") return null;
    const service = items[0].delivery_service;
    if (!service || typeof service.mode !== "string" || !Object.hasOwn(LETTER_DELIVERY_LABELS, service.mode) || service.fee !== LETTER_DELIVERY_FEE) return null;
    const mode = service.mode as LetterDeliveryMode;
    return {mode,label:LETTER_DELIVERY_LABELS[mode],fee:LETTER_DELIVERY_FEE,paid:status === "paid"};
}

export function deliveryWhatsAppText(service: LetterDelivery | null) {
    if (!service?.paid) return "";
    return ` Jasa kirim ${service.label} Rp10.000 sudah termasuk pembayaran (lunas). Saya akan melengkapi kanal/kontak penerima${service.mode === "courier" ? ", nama pengirim" : ""}, dan jadwal pengiriman melalui chat ini. Jadwal dikonfirmasi bersama admin.`;
}
