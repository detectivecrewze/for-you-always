"use client";

import { useCallback, useEffect, useState } from "react";
import Navbar from "../../components/Navbar";

type FulfillmentItem = {
    product_id: string;
    status: string;
    studio_url?: string | null;
    gift_url?: string | null;
    email_status?: string;
};

type SandboxOrder = {
    invoice: string;
    amount: number;
    items: { id: string; name: string }[];
    status: "pending" | "paid" | "expired" | "refunded";
    payment_url: string | null;
    fulfillment: FulfillmentItem & { items?: FulfillmentItem[] };
    email_delivery?: string;
};

const money = (amount: number) => `Rp${amount.toLocaleString("id-ID")}`;

export default function DokuSandboxStatusPage() {
    const [invoice, setInvoice] = useState("");
    const [order, setOrder] = useState<SandboxOrder | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    const loadOrder = useCallback(async (id: string, quiet = false) => {
        if (!quiet) setLoading(true);
        try {
            const response = await fetch(`/api/doku-sandbox?invoice=${encodeURIComponent(id)}`, { cache: "no-store" });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Status belum dapat dimuat.");
            setOrder(data);
            setError("");
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Status belum dapat dimuat.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const id = new URLSearchParams(window.location.search).get("invoice") || "";
        setInvoice(id);
        if (!id) {
            setError("Invoice sandbox tidak ditemukan. Mulai checkout dari katalog lokal.");
            setLoading(false);
            return;
        }
        void loadOrder(id);
    }, [loadOrder]);

    const runAction = async (action: "reconcile" | "fulfill") => {
        setBusy(true);
        setError("");
        try {
            const response = await fetch("/api/doku-sandbox", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, invoice }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Belum dapat memperbarui pesanan.");
            setOrder(data);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Belum dapat memperbarui pesanan.");
        } finally {
            setBusy(false);
        }
    };

    const fulfillment = order?.fulfillment;
    const fulfilledItems = fulfillment?.items || (fulfillment?.product_id ? [fulfillment] : []);
    const allReady = order?.status === "paid" && fulfilledItems.length > 0 &&
        fulfilledItems.every(item => item.status === "ready");

    useEffect(() => {
        if (!invoice || !order || allReady || order.status === "expired" || order.status === "refunded") return;
        const timer = window.setInterval(() => void loadOrder(invoice, true), 6000);
        return () => window.clearInterval(timer);
    }, [invoice, order, allReady, loadOrder]);

    return (
        <div style={{ minHeight: "100vh", background: "#faf7f2", color: "#382a24" }}>
            <Navbar />
            <main style={{ maxWidth: 760, margin: "0 auto", padding: "140px 20px 80px" }}>
                <div style={{ padding: "32px clamp(20px, 5vw, 48px)", borderRadius: 24, background: "#fff", border: "1px solid #eadbd0", boxShadow: "0 16px 48px #382a2412" }}>
                    <p style={{ margin: "0 0 12px", color: "#b04451", fontSize: 12, fontWeight: 800, letterSpacing: ".14em" }}>DOKU SANDBOX · PEMBAYARAN SIMULASI</p>
                    <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(34px, 6vw, 52px)", fontWeight: 500, margin: "0 0 8px" }}>
                        {loading ? "Memuat pesanan..." : order?.status === "paid" ? "Pembayaran berhasil" : order?.status === "pending" ? "Selesaikan pembayaran" : "Status pesanan"}
                    </h1>
                    <p style={{ color: "#75655d", lineHeight: 1.65, margin: "0 0 28px" }}>
                        {order?.status === "paid"
                            ? allReady ? "Gift uji sudah siap. Cek link dan email uji di bawah." : "Pembayaran terverifikasi. Gift dan email uji sedang diproses."
                            : "Buka pembayaran DOKU di tab baru. Halaman ini akan memeriksa status secara otomatis."}
                    </p>
                    {error && <p role="alert" style={{ padding: 14, borderRadius: 12, background: "#fff1f0", color: "#a63232" }}>{error}</p>}
                    {order && <>
                        <div style={{ display: "grid", gap: 6, padding: "18px 0", borderTop: "1px solid #eee2d8", borderBottom: "1px solid #eee2d8", fontSize: 14 }}>
                            <div><strong>Invoice:</strong> {order.invoice}</div>
                            <div><strong>Total:</strong> {money(order.amount)}</div>
                            <div><strong>Status:</strong> {order.status === "paid" ? "Sudah dibayar" : order.status === "pending" ? "Menunggu pembayaran" : order.status}</div>
                            <div><strong>Gift:</strong> {order.items.map(item => item.name).join(", ")}</div>
                            {order.status === "paid" && <div><strong>Email uji:</strong> {order.email_delivery === "sent" ? "Terkirim" : order.email_delivery === "blocked" ? "Tidak dikirim (alamat di luar daftar penguji)" : order.email_delivery || "Sedang diproses"}</div>}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "24px 0" }}>
                            {order.status === "pending" && order.payment_url &&
                                <a href={order.payment_url} target="_blank" rel="noopener noreferrer" style={{ padding: "13px 20px", borderRadius: 999, background: "#b04451", color: "white", fontWeight: 700, textDecoration: "none" }}>Buka pembayaran DOKU ↗</a>}
                            <button onClick={() => void loadOrder(invoice)} disabled={busy} style={{ padding: "12px 18px", borderRadius: 999, border: "1px solid #d8bbae", background: "white", cursor: "pointer" }}>Perbarui status</button>
                            {order.status === "pending" && <button onClick={() => void runAction("reconcile")} disabled={busy} style={{ padding: "12px 18px", borderRadius: 999, border: "1px solid #d8bbae", background: "white", cursor: "pointer" }}>Cek ke DOKU</button>}
                            {order.status === "paid" && !allReady && <button onClick={() => void runAction("fulfill")} disabled={busy} style={{ padding: "12px 18px", borderRadius: 999, border: "1px solid #d8bbae", background: "white", cursor: "pointer" }}>Proses gift & email uji</button>}
                        </div>
                        {order.status === "pending" && <p style={{ color: "#75655d", fontSize: 13, lineHeight: 1.6 }}>Setelah simulasi selesai, kembali ke tab ini. Jika webhook belum masuk, tunggu 60 detik sejak checkout dibuat lalu klik “Cek ke DOKU”.</p>}
                        {order.status === "paid" && fulfilledItems.map(item => (
                            <div key={item.product_id} style={{ marginTop: 14, padding: 18, border: "1px solid #eadbd0", borderRadius: 16 }}>
                                <strong>{order.items.find(product => product.id === item.product_id)?.name || item.product_id}</strong>
                                <span style={{ marginLeft: 10, fontSize: 12, color: item.status === "ready" ? "#28864e" : "#a36a27" }}>{item.status === "ready" ? "Siap" : item.status === "failed" ? "Perlu diproses ulang" : "Sedang dibuat"}</span>
                                {item.product_id.endsWith("_dfy") ? <p style={{ marginBottom: 0, color: "#75655d", fontSize: 13 }}>Terima Jadi dicatat untuk tim. <a href={`https://wa.me/6281936109076?text=${encodeURIComponent(`Halo For You, Always. Saya sudah membayar layanan Terima Jadi untuk ${item.product_id.replace(/_dfy$/, "")}. Order ID: ${order.invoice}. Saya siap mengirim bahan yang diperlukan.`)}`} target="_blank" rel="noopener noreferrer" style={{ color: "#b04451", fontWeight: 700 }}>Kirim bahan via WhatsApp ↗</a></p> :
                                    item.studio_url ? <p style={{ marginBottom: 0 }}><a href={item.studio_url} target="_blank" rel="noopener noreferrer" style={{ color: "#b04451", fontWeight: 700 }}>Buka Studio Gift ↗</a></p> : null}
                            </div>
                        ))}
                    </>}
                    <p style={{ margin: "28px 0 0", color: "#9a8a80", fontSize: 12 }}>Halaman ini hanya untuk pengujian lokal. Pembayaran memakai uang simulasi DOKU sandbox.</p>
                </div>
            </main>
        </div>
    );
}
