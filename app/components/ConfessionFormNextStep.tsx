"use client";
import { useState } from "react";
import type { ConfessionFormAction } from "@/lib/confession-form-action";
export default function ConfessionFormNextStep({ action, invoice, sandbox, onRefresh }: {
    action: ConfessionFormAction; invoice: string; sandbox: boolean; onRefresh: () => Promise<void>;
}) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function retry() {
        setBusy(true); setError("");
        try {
            const response = await fetch(sandbox ? "/api/doku-sandbox" : "/api/doku", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "fulfill", invoice }) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Form belum tersedia. Coba lagi sebentar.");
            await onRefresh();
        } catch (e) { setError(e instanceof Error ? e.message : "Belum berhasil. Coba lagi."); }
        finally { setBusy(false); }
    }
    return <section data-testid="confession-form-next-step" style={{ margin: "24px 0", padding: 24, border: "1px solid #dfcdbc", borderRadius: 20, background: "#fffaf2" }}>
        <small style={{ letterSpacing: ".12em", color: "#99624f" }}>CONFESSION PAGE · TERIMA JADI</small>
        <h2 style={{ fontFamily: "var(--font-display)", fontSize: 29, color: "#382a24", margin: "10px 0" }}>{action.url ? "Ceritakan tentang kalian." : "Pembayaran diterima, form sedang disiapkan."}</h2>
        <p style={{ fontSize: 13, lineHeight: 1.75, color: "#74645c" }}>{action.url ? "Isi form singkat berisi cerita, pilihan warna, serta foto dan MP3 bila ada. Tim kami akan merangkai gift dari bahanmu." : "Kamu tidak perlu membayar ulang. Periksa kembali sebentar lagi atau hubungi admin dengan nomor pesanan ini."}</p>
        {action.url ? <a href={action.url} target="_blank" rel="noopener noreferrer" style={{ display: "block", textAlign: "center", padding: 15, borderRadius: 99, background: "#3e684b", color: "white", fontSize: 14, fontWeight: 700, textDecoration: "none" }}>Isi form Confession →</a> : <button type="button" disabled={busy} onClick={retry} style={{ padding: "13px 22px", borderRadius: 99, border: "1px solid #d2b7a6", background: "white", color: "#633841", cursor: "pointer" }}>{busy ? "Memeriksa…" : "Periksa kembali"}</button>}
        {error && <p role="status" style={{ color: "#a52d39", fontSize: 12 }}>{error}</p>}
        <p style={{ fontSize: 12, lineHeight: 1.7, color: "#8b7567" }}>Preview pertama maksimal 1×24 jam setelah bahan lengkap. Maksimal tiga revisi; waktu revisi di luar estimasi pertama. Link final dikirim tim setelah ditinjau.</p>
        <a href={`https://wa.me/6281936109076?text=${encodeURIComponent("Halo For You, Always. Saya perlu bantuan form Confession. Order ID: " + invoice)}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "#3e684b" }}>Butuh bantuan? Hubungi admin</a>
    </section>;
}
