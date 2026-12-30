export type ConfessionFormAction = { url: string | null };
type Row = Record<string, unknown>;
export function readConfessionFormAction(fulfillment: unknown, paymentStatus: unknown): ConfessionFormAction | null {
    if (paymentStatus !== "paid" || !fulfillment || typeof fulfillment !== "object") return null;
    const input = fulfillment as Row;
    const rows = Array.isArray(input.items) ? input.items : [input];
    const row = rows.find((item): item is Row => !!item && typeof item === "object" && item.product_id === "confession-page_dfy" && item.customer_action_type === "form");
    if (!row) return null;
    if (row.status !== "ready" || typeof row.form_url !== "string" || row.customer_action_url !== row.form_url) return { url: null };
    try {
        const url = new URL(row.form_url);
        const local = process.env.NODE_ENV === "development" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
        if ((!local && (url.protocol !== "https:" || url.hostname !== "would.for-you-always.my.id" || (url.port && url.port !== "443"))) || url.username || url.password || url.search || !/^\/form\/crush-note-[a-f0-9]{24}$/.test(url.pathname) || !/^#token=[a-f0-9]{64}$/.test(url.hash)) return { url: null };
        return { url: url.href };
    } catch { return { url: null }; }
}
