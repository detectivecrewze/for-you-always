"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {useRouter} from "next/navigation";
import { useCart, type CartItem } from "../context/CartContext";
import posthog from 'posthog-js';
import { rememberMetaCheckout, trackInitiateCheckout } from "@/lib/pixel";
import {LETTER_DELIVERY_FEE, LETTER_DELIVERY_LABELS, type LetterDeliveryMode} from "@/lib/letter-delivery";

interface CartCheckoutModalProps {
    onClose: () => void;
    directItem?: CartItem;
}

const getReviewItemTitle = (item: CartItem) => item.fulfillmentMode === "done_for_you"
    ? item.title.replace(/\s*\(Terima Jadi\)\s*$/i, "")
    : item.title;

export default function CartCheckoutModal({ onClose, directItem }: CartCheckoutModalProps) {
    const router = useRouter();
    const { items: cartItems, cartTotal: cartContextTotal, clearCart } = useCart();
    const items = directItem ? [directItem] : cartItems;
    const baseTotal = directItem ? directItem.numericPrice : cartContextTotal;
    const hasLetterDfy = items.some(item => item.id === "letter" && item.fulfillmentMode === "done_for_you");
    const invalidLetterCart = hasLetterDfy && items.length !== 1;
    const deliveryAvailable = hasLetterDfy && !invalidLetterCart && ["doku", "doku-sandbox"].includes(process.env.NEXT_PUBLIC_CHECKOUT_PROVIDER || "");
    const [deliveryEnabled, setDeliveryEnabled] = useState(false);
    const [deliveryMode, setDeliveryMode] = useState<LetterDeliveryMode | "">("");
    const deliverySelected = deliveryAvailable && deliveryEnabled && deliveryMode !== "";
    const cartTotal = baseTotal + (deliverySelected ? LETTER_DELIVERY_FEE : 0);
    const [step, setStep] = useState<"form" | "review">("form");
    const [isLoading, setIsLoading] = useState(false);
    const [customerDetails, setCustomerDetails] = useState({ firstName: "", email: "", phone: "" });
    const [closing, setClosing] = useState(false);
    const [memoriaNotice, setMemoriaNotice] = useState<{ isActive: boolean; title: string; message: string }>({
        isActive: false,
        title: "Info Khusus Memoria:",
        message: "",
    });
    const initialCheckoutRef = useRef({ items, cartTotal, source: directItem ? "direct_checkout" : "cart" });
    const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sandboxCheckoutIdRef = useRef<string | null>(null);
    const checkoutFingerprintRef = useRef<string | null>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        const initialCheckout = initialCheckoutRef.current;
        if (initialCheckout.items.length > 0 && process.env.NEXT_PUBLIC_CHECKOUT_PROVIDER !== "doku-sandbox") {
            trackInitiateCheckout(initialCheckout.items, initialCheckout.cartTotal);
            void import("posthog-js").then(({ default: posthog }) => posthog.capture("checkout_started", {
                product_ids: initialCheckout.items.map((item) => item.id),
                product_id: initialCheckout.items.length === 1 ? initialCheckout.items[0].id : undefined,
                price: initialCheckout.cartTotal,
                currency: "IDR",
                source: initialCheckout.source,
                fulfillment_mode: initialCheckout.items.length === 1 ? (initialCheckout.items[0].fulfillmentMode || "self_service") : "mixed",
            })).catch(() => {});
        }
        const controller = new AbortController();
        fetch("/api/public/memoria-notice", { signal: controller.signal })
            .then(res => res.ok ? res.json() : null)
            .then(data => {
                if (data?.notice) setMemoriaNotice(data.notice);
            })
            .catch((error: unknown) => {
                if (error instanceof DOMException && error.name === "AbortError") return;
            });
        return () => controller.abort();
    }, []);

    useEffect(() => () => {
        if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    }, []);

    useEffect(() => {
        document.body.classList.add("checkout-modal-open");

        return () => {
            document.body.classList.remove("checkout-modal-open");
        };
    }, []);
    
    const hasMemoria = items.some(item => item.id === "loves");
    const isDoneForYou = items.length === 1 && items[0]?.fulfillmentMode === "done_for_you";

    const handleClose = useCallback(() => {
        if (closeTimerRef.current) return;
        setClosing(true);
        closeTimerRef.current = setTimeout(() => onCloseRef.current(), 180);
    }, []);

    const handleNext = (e: React.FormEvent) => {
        e.preventDefault();
        if (invalidLetterCart || (deliveryAvailable && deliveryEnabled && !deliveryMode)) return;
        setStep("review");
    };

    const handleCheckout = async () => {
        if (invalidLetterCart || (deliveryAvailable && deliveryEnabled && !deliveryMode)) return;
        setIsLoading(true);
        try {
            const dokuProvider = process.env.NEXT_PUBLIC_CHECKOUT_PROVIDER;
            if (dokuProvider === "doku-sandbox" || dokuProvider === "doku") {
                const checkoutInput = {
                    items: items.map(item => ({
                        id: item.fulfillmentMode === "done_for_you" ? `${item.id}_dfy` : item.isThreeSlot ? `${item.id}_3slot` : item.id,
                        quantity: 1,
                        ...(deliverySelected && item.id === "letter" ? {delivery_mode: deliveryMode} : {}),
                    })),
                    customer: {name:customerDetails.firstName,email:customerDetails.email,phone:customerDetails.phone},
                };
                const fingerprint = JSON.stringify(checkoutInput);
                if (checkoutFingerprintRef.current !== fingerprint) sandboxCheckoutIdRef.current = null;
                checkoutFingerprintRef.current = fingerprint;
                const checkoutId = sandboxCheckoutIdRef.current ?? crypto.randomUUID();
                sandboxCheckoutIdRef.current = checkoutId;
                const res = await fetch(dokuProvider === "doku" ? "/api/doku" : "/api/doku-sandbox", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        action: "checkout",
                        idempotency_key: checkoutId,
                        ...checkoutInput,
                    }),
                });
                const data = await res.json();
                if (!res.ok || !data.invoice || !data.payment_url) {
                    if (res.status === 409) sandboxCheckoutIdRef.current = null;
                    throw new Error(data.error || "Checkout DOKU belum tersedia.");
                }
                const invoice = data.invoice as string;
                if (data.status === "expired" || data.status === "refunded") {
                    sandboxCheckoutIdRef.current = null;
                    throw new Error("Invoice sebelumnya sudah tidak aktif. Klik bayar kembali untuk membuat pembayaran baru.");
                }
                if (data.status === "paid") {
                    router.push(`/order-status?order_id=${encodeURIComponent(invoice)}`);
                    return;
                }
                if (dokuProvider === "doku") {
                    rememberMetaCheckout(invoice, cartTotal, items.map(item => item.id));
                    posthog.capture("payment_submitted", {
                        order_id: invoice, total: cartTotal, price: cartTotal,
                        item_count: items.length, products: items.map(item => item.title),
                        product_ids: items.map(item => item.id),
                        product_id: items.length === 1 ? items[0].id : undefined,
                        currency: "IDR", source: directItem ? "direct_checkout" : "cart",
                        fulfillment_mode: items.length === 1
                            ? (items[0].fulfillmentMode || "self_service") : "mixed",
                    });
                }
                if (!directItem) clearCart();
                window.sessionStorage.setItem(dokuProvider === "doku"
                    ? "fya_doku_last_invoice" : "fya_doku_sandbox_last_invoice", invoice);
                window.location.assign(data.payment_url);
                return;
            }
            const orderId = items.length === 1
                ? `ORDER-${items[0].id.toUpperCase()}-${Date.now()}`
                : `ORDER-BUNDLE-${Date.now()}`;
            const gatewayUrl = process.env.NEXT_PUBLIC_PAYMENT_GATEWAY_URL || "https://pakasir-gateway.aldoramadhan16.workers.dev";
            const res = await fetch(`${gatewayUrl}/api/checkout`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    order_id: orderId,
                    gross_amount: cartTotal,
                    product_type: items.map(i => i.fulfillmentMode === "done_for_you" ? `${i.id}_dfy` : i.isThreeSlot ? `${i.id}_3slot` : i.id).join(","),
                    customer_details: {
                        first_name: customerDetails.firstName,
                        email: customerDetails.email,
                        phone: customerDetails.phone,
                    },
                    item_details: items.map(i => ({
                        id: i.id,
                        price: i.numericPrice,
                        quantity: 1,
                        name: i.title,
                    })),
                }),
            });

            const data = await res.json();
            if (data.redirectUrl) {
                rememberMetaCheckout(orderId, cartTotal, items.map(i => i.id));
                posthog.capture('payment_submitted', {
                    order_id: orderId,
                    total: cartTotal,
                    price: cartTotal,
                    item_count: items.length,
                    products: items.map(i => i.title),
                    product_ids: items.map(i => i.id),
                    product_id: items.length === 1 ? items[0].id : undefined,
                    currency: 'IDR',
                    source: directItem ? 'direct_checkout' : 'cart',
                    fulfillment_mode: items.length === 1 ? (items[0].fulfillmentMode || 'self_service') : 'mixed',
                });
                handleClose();
                if (!directItem) clearCart();
                setIsLoading(false);
                window.location.href = data.redirectUrl;
            } else {
                console.error("Checkout error:", data);
                alert("Gagal memproses pembayaran. Coba lagi ya.");
                setIsLoading(false);
            }
        } catch (error) {
            console.error("Checkout system error:", error);
            alert(error instanceof Error ? error.message : "Terjadi kesalahan sistem. Coba lagi.");
            setIsLoading(false);
        }
    };

    const inputStyle: React.CSSProperties = {
        width: "100%",
        padding: "14px 16px",
        borderRadius: 12,
        border: "1px solid #e0d4cc",
        background: "rgba(250,247,242,0.5)",
        outline: "none",
        fontSize: 15,
        color: "#382a24",
        transition: "all 0.3s ease",
        boxSizing: "border-box",
    };

    return (
        <div className="checkout-modal-backdrop" style={{
            position: "fixed", inset: 0,
            background: "rgba(29,24,22,0.68)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
            zIndex: 2000000,
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: 20,
            opacity: closing ? 0 : 1,
            transition: "opacity 0.2s ease",
        }}>
            <div className="checkout-modal-panel" role="dialog" aria-modal="true" aria-labelledby="checkout-modal-title" style={{
                background: "#fff",
                width: "100%", maxWidth: 520,
                borderRadius: 28,
                padding: "36px 32px",
                position: "relative",
                boxShadow: "0 32px 64px rgba(0,0,0,0.15)",
                transform: closing ? "scale(0.95) translateY(10px)" : "scale(1) translateY(0)",
                transition: "transform 0.2s cubic-bezier(0.4,0,0.2,1)",
                maxHeight: "92vh",
                overflowY: "auto",
            }}>
                {/* Close button */}
                <button
                    onClick={handleClose}
                    style={{
                        position: "absolute", top: 20, right: 20,
                        background: "white",
                        border: "1px solid #e0d4cc",
                        borderRadius: "50%",
                        width: 44, height: 44,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        cursor: "pointer", color: "#8b7e75",
                        transition: "all 0.2s ease",
                        zIndex: 2,
                    }}
                    aria-label="Tutup checkout"
                >
                    <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>

                {step === "form" ? (
                    <>
                        <h3 id="checkout-modal-title" className="checkout-modal-title" style={{
                            fontFamily: "var(--font-display)",
                            fontSize: 30, color: "#1d1816",
                            margin: "0 0 8px", paddingRight: 64,
                            letterSpacing: "-0.02em", lineHeight: 1.08,
                            overflowWrap: "anywhere",
                        }}>
                            Checkout <span style={{ fontStyle: "italic", color: items.length > 1 ? "#a67c52" : items[0]?.themeColor || "#a67c52" }}>
                                {items.length > 1 ? "Bundle" : items[0]?.title || "Kado"}
                            </span>
                        </h3>
                        <p style={{ fontSize: 13, color: "#8b7e75", margin: "0 0 28px", lineHeight: 1.6, fontFamily: "var(--font-sans)" }}>
                            {isDoneForYou && (items[0]?.id === "confession-page" || (items[0]?.id === "birthday" && process.env.NEXT_PUBLIC_BIRTHDAY_FORM_ENABLED !== "false") || (items[0]?.id === "invitation" && process.env.NEXT_PUBLIC_INVITATION_FORM_ENABLED !== "false") || (items[0]?.id === "retro" && process.env.NEXT_PUBLIC_RETRO_FORM_ENABLED !== "false") || (items[0]?.id === "sorry" && process.env.NEXT_PUBLIC_SORRY_FORM_ENABLED !== "false") || (items[0]?.id === "letter" && process.env.NEXT_PUBLIC_LETTER_FORM_ENABLED !== "false"))
                                ? (items[0]?.id === "birthday" ? "Setelah pembayaran, lengkapi form Birthday Scrapbook melalui email atau halaman pesanan. Pilih tema, tulis pesan sendiri atau minta bantuan tim, unggah foto/video kenangan (minimal 1), serta pilih lagu atau unggah MP3." : items[0]?.id === "invitation" ? "Setelah pembayaran, lengkapi form Invitation / Rundown melalui email atau halaman pesanan. Pilih ajakan interaktif atau isi rundown sendiri; tim akan merangkai dan memberikan preview." : items[0]?.id === "retro" ? "Setelah pembayaran, lengkapi form Retro Edition melalui email atau halaman pesanan. Siapkan surat, lagu, serta foto/video kenangan; tim akan merangkai dan memberikan preview." : items[0]?.id === "sorry" ? "Setelah pembayaran, lengkapi form Sorry Letter melalui petunjuk di email atau halaman pesanan. Tulis sendiri atau minta bantuan tim; link final dikirim setelah selesai." : items[0]?.id === "letter" ? "Setelah pembayaran, lengkapi form Letter melalui petunjuk di email atau halaman pesanan. Tim kami akan merangkai gift dan mengirim link final setelah selesai." : "Setelah pembayaran, lengkapi bahan Confession melalui petunjuk di email atau halaman pesanan. Tim kami akan merangkai cerita dan mengirim link final setelah selesai.")
                                : isDoneForYou
                                ? "Setelah pembayaran, kirim bahan melalui WhatsApp. Tim kami akan mengerjakan gift dan mengirim link final setelah selesai."
                                : items.length > 1
                                    ? "Akses semua kado digital akan dikirim otomatis ke email kamu."
                                    : "Akses kado digital akan dikirim otomatis ke email kamu."}
                        </p>

                        {hasMemoria && memoriaNotice.isActive && (
                            <div style={{
                                background: "#fff9f0",
                                border: "1px solid #f0dfb8",
                                padding: "12px 16px",
                                borderRadius: "12px",
                                marginBottom: "20px",
                                color: "#6e4b20",
                                fontSize: 13,
                                fontFamily: "var(--font-sans)",
                                lineHeight: 1.5,
                                display: "flex",
                                alignItems: "flex-start",
                                gap: 10
                            }}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a67c52" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
                                    <circle cx="12" cy="12" r="10" />
                                    <line x1="12" y1="8" x2="12" y2="12" />
                                    <line x1="12" y1="16" x2="12.01" y2="16" />
                                </svg>
                                <div>
                                    <strong style={{ color: "#382a24" }}>{memoriaNotice.title || "Info Khusus Memoria:"}</strong>{" "}
                                    {memoriaNotice.message}
                                </div>
                            </div>
                        )}

                        {invalidLetterCart && <div role="alert" style={{padding:16, marginBottom:18, borderRadius:12, background:"#fff5f3", color:"#8b1d2c",fontSize:13,lineHeight:1.6}}>
                            Letter Terima Jadi dibeli satu per checkout. Gunakan tombol Pesan pada <a href="/catalog/letter" style={{color:"inherit",fontWeight:700}}>halaman Letter</a>, lalu pilih Terima Jadi untuk membelinya terpisah. Isi keranjangmu tetap tersimpan.
                        </div>}
                        <form onSubmit={handleNext} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                            {[
                                { label: "Nama Panggilan", type: "text", key: "firstName", placeholder: "Contoh: Budi", icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" },
                                { label: "Email Kamu", type: "email", key: "email", placeholder: "Akses akan dikirim ke sini", icon: "M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" },
                                { label: "Nomor WhatsApp", type: "tel", key: "phone", placeholder: "Contoh: 08123456789 / +60123456789", icon: "M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" },
                            ].map(field => (
                                <div key={field.key} style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                                    <label style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: "#8b7e75", textTransform: "uppercase", display: "flex", alignItems: "center", gap: 8, fontFamily: "var(--font-sans)" }}>
                                        <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="#cdab8f" strokeWidth={2.5}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d={field.icon} />
                                        </svg>
                                        {field.label}
                                    </label>
                                    <input
                                        type={field.type}
                                        required
                                        value={customerDetails[field.key as keyof typeof customerDetails]}
                                        onChange={e => setCustomerDetails({ ...customerDetails, [field.key]: e.target.value })}
                                        style={inputStyle}
                                        onFocus={e => { e.target.style.background = "#fff"; e.target.style.borderColor = "#cdab8f"; e.target.style.boxShadow = "0 0 0 4px rgba(205,171,143,0.1)"; }}
                                        onBlur={e => { e.target.style.background = "rgba(250,247,242,0.5)"; e.target.style.borderColor = "#e0d4cc"; e.target.style.boxShadow = "none"; }}
                                        placeholder={field.placeholder}
                                    />
                                </div>
                            ))}

                            {deliveryAvailable && <fieldset style={{margin:0,padding:18,border:"1px solid #e0d4cc",borderRadius:16,background:"#faf7f2",fontFamily:"var(--font-sans)"}}>
                                <legend style={{fontSize:11,fontWeight:700,color:"#74645c",padding:"0 6px"}}>OPSIONAL · LETTER TERIMA JADI</legend>
                                <p id="letter-delivery-slot-notice" style={{margin:"0 0 14px",padding:"12px 14px",border:"1px solid #f0dfb8",borderRadius:10,background:"#fff9f0",fontSize:12,color:"#6e4b20",lineHeight:1.65}}>
                                    <strong>Info slot jasa kirim:</strong> Pengiriman Anonymous dan Perantara pada <strong>31 Desember 2026 dan 1 Januari 2027</strong> sudah penuh. Silakan pilih tanggal lain bersama admin.
                                </p>
                                <label style={{display:"flex",alignItems:"flex-start",gap:10,cursor:"pointer",fontSize:14,fontWeight:700,color:"#382a24",lineHeight:1.5}}>
                                    <input type="checkbox" aria-describedby="letter-delivery-slot-notice" checked={deliveryEnabled} onChange={e=>{setDeliveryEnabled(e.target.checked); if(!e.target.checked)setDeliveryMode("");}} style={{accentColor:"#8b1d2c",width:18,height:18,flexShrink:0,marginTop:2}} />
                                    Tambah jasa kirim Rp10.000
                                </label>
                                {deliveryEnabled && <p style={{fontSize:12,color:"#74645c",lineHeight:1.6,margin:"8px 0 0"}}>Tim kami mengirimkan link surat ke penerima. Tanpa tambahan ini, link final dikirim ke kamu untuk dibagikan sendiri.</p>}
                                {deliveryEnabled && <div style={{display:"grid",gap:10,marginTop:14}}>
                                    {(["anonymous","courier"] as const).map(mode=><label key={mode} style={{display:"flex",alignItems:"flex-start",gap:10,padding:12,border:"1px solid #e0d4cc",borderRadius:10,background:deliveryMode===mode?"#fff2f3":"#fff",cursor:"pointer"}}>
                                        <input type="radio" name="letter-delivery" value={mode} required checked={deliveryMode===mode} onChange={()=>setDeliveryMode(mode)} style={{accentColor:"#8b1d2c",marginTop:3}} />
                                        <span style={{fontSize:13,color:"#382a24",lineHeight:1.5}}><strong>{LETTER_DELIVERY_LABELS[mode]}</strong><span style={{display:"block",fontSize:12,color:"#74645c"}}>{mode==="anonymous"?"Admin mengirim tanpa menyebut nama pengirim.":"Admin menyebut nama pengirim sesuai arahanmu."}</span></span>
                                    </label>)}
                                </div>}
                                {deliveryEnabled && <p style={{fontSize:11,color:"#74645c",lineHeight:1.65,margin:"12px 0 0"}}>{process.env.NEXT_PUBLIC_LETTER_FORM_ENABLED !== "false" ? "Kontak penerima dan jadwal dilengkapi di form setelah bayar." : "Kontak penerima dan jadwal dilengkapi lewat WhatsApp admin setelah bayar."} Jadwal dikonfirmasi bersama admin. Jika tidak dapat dilayani, kamu bisa memilih jadwal lain atau refund biaya jasa Rp10.000.</p>}
                            </fieldset>}
                            <button
                                type="submit"
                                disabled={invalidLetterCart}
                                style={{
                                    width: "100%", padding: "15px", marginTop: 8,
                                    borderRadius: 12, border: "none",
                                    background: "#1d1816", color: "#fff",
                                    fontSize: 11, fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase",
                                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                                    boxShadow: "0 8px 24px rgba(29,24,22,0.25)",
                                    cursor: "pointer", transition: "all 0.3s ease",
                                    fontFamily: "var(--font-sans)",
                                }}
                                onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.background = "#a67c52"; }}
                                onMouseLeave={e => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.background = "#1d1816"; }}
                            >
                                Lanjutkan Review
                                <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                                </svg>
                            </button>
                        </form>
                    </>
                ) : (
                    <>
                        <h3 style={{ fontFamily: "var(--font-display)", fontSize: 26, color: "#1d1816", margin: "0 0 4px", letterSpacing: "-0.02em" }}>
                            Review Pesanan
                        </h3>
                        <p style={{ fontSize: 13, color: "#8b7e75", margin: "0 0 22px", fontFamily: "var(--font-sans)" }}>
                            Pastikan detail pesanan dan email kamu sudah benar.
                        </p>

                        {hasMemoria && memoriaNotice.isActive && (
                            <div style={{
                                background: "#fff9f0",
                                border: "1px solid #f0dfb8",
                                padding: "12px 16px",
                                borderRadius: "12px",
                                marginBottom: "20px",
                                color: "#6e4b20",
                                fontSize: 13,
                                fontFamily: "var(--font-sans)",
                                lineHeight: 1.5,
                                display: "flex",
                                alignItems: "flex-start",
                                gap: 10
                            }}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a67c52" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
                                    <circle cx="12" cy="12" r="10" />
                                    <line x1="12" y1="8" x2="12" y2="12" />
                                    <line x1="12" y1="16" x2="12.01" y2="16" />
                                </svg>
                                <div>
                                    <strong style={{ color: "#382a24" }}>{memoriaNotice.title || "Info Khusus Memoria:"}</strong>{" "}
                                    {memoriaNotice.message}
                                </div>
                            </div>
                        )}

                        <div style={{
                            background: "rgba(250,247,242,0.8)",
                            borderRadius: 16,
                            border: "1px solid rgba(205,171,143,0.3)",
                            overflow: "hidden",
                        }}>
                            {/* Customer info */}
                            <div style={{ padding: "16px 18px", borderBottom: "1px solid rgba(205,171,143,0.15)" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                                    <span style={{ fontSize: 12, color: "#8b7e75", fontFamily: "var(--font-sans)" }}>Nama</span>
                                    <span style={{ fontSize: 12, fontWeight: 700, color: "#382a24", fontFamily: "var(--font-sans)" }}>{customerDetails.firstName}</span>
                                </div>
                                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, background: "#fef1f2", padding: "8px 10px", borderRadius: 8, border: "1px solid #fbd5da", margin: "0 -2px" }}>
                                    <span style={{ fontSize: 12, color: "#c9184a", fontWeight: 700, fontFamily: "var(--font-sans)" }}>Email</span>
                                    <span style={{ fontSize: 12, fontWeight: 900, color: "#c9184a", fontFamily: "var(--font-sans)", wordBreak: "break-all", textAlign: "right", maxWidth: "60%" }}>{customerDetails.email}</span>
                                </div>
                                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                                    <span style={{ fontSize: 12, color: "#8b7e75", fontFamily: "var(--font-sans)" }}>WhatsApp</span>
                                    <span style={{ fontSize: 12, fontWeight: 700, color: "#382a24", fontFamily: "var(--font-sans)" }}>{customerDetails.phone}</span>
                                </div>
                            </div>

                            {/* Item list */}
                            <div style={{ padding: "12px 18px" }}>
                                <p style={{ fontSize: 10, fontWeight: 700, color: "#8b7e75", letterSpacing: "0.08em", textTransform: "uppercase", margin: "0 0 10px", fontFamily: "var(--font-sans)" }}>
                                    Kado yang dibeli
                                </p>
                                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                    {items.map((item, index) => (
                                        <div key={item.cartItemId || `${item.id}-${index}`} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: 12 }}>
                                            <div style={{ display: "grid", gridTemplateColumns: "10px minmax(0, 1fr)", alignItems: "center", gap: 8, minWidth: 0 }}>
                                                <div style={{ width: 10, height: 10, borderRadius: "50%", background: item.themeColor || "#cdab8f", flexShrink: 0 }} />
                                                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "5px 7px", minWidth: 0 }}>
                                                    <span style={{ fontSize: 13, lineHeight: 1.35, color: "#382a24", fontFamily: "var(--font-sans)", fontWeight: 500 }}>{getReviewItemTitle(item)}</span>
                                                    {item.fulfillmentMode === "done_for_you" && (
                                                        <span style={{ display: "inline-flex", alignItems: "center", minHeight: 20, padding: "3px 7px", borderRadius: 999, background: `${item.themeColor}18`, color: item.themeColor, fontFamily: "var(--font-sans)", fontSize: 7.5, lineHeight: 1, fontWeight: 800, letterSpacing: ".055em", whiteSpace: "nowrap", flexShrink: 0 }}>
                                                            TERIMA JADI
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: 5, minWidth: 58 }}>
                                                {item.oldNumericPrice && (
                                                    <span style={{
                                                        fontSize: 11, fontWeight: 600,
                                                        color: "#c0392b",
                                                        textDecoration: "line-through",
                                                        opacity: 0.65,
                                                        fontFamily: "var(--font-sans)",
                                                    }}>
                                                        Rp {item.oldNumericPrice.toLocaleString("id-ID")}
                                                    </span>
                                                )}
                                                <span style={{ fontSize: 13, fontWeight: 700, color: "#382a24", fontFamily: "var(--font-sans)", whiteSpace: "nowrap" }}>
                                                    Rp {item.numericPrice.toLocaleString("id-ID")}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {deliverySelected && <div style={{display:"flex",justifyContent:"space-between",gap:12,marginTop:12,color:"#8b1d2c",fontSize:12,lineHeight:1.5,fontFamily:"var(--font-sans)"}}>
                                    <span>Jasa kirim {LETTER_DELIVERY_LABELS[deliveryMode]}</span><strong style={{whiteSpace:"nowrap"}}>Rp 10.000</strong>
                                </div>}
                                {/* Total */}
                                <div style={{
                                    display: "flex", justifyContent: "space-between", alignItems: "baseline",
                                    marginTop: 14, paddingTop: 12,
                                    borderTop: "1px dashed rgba(205,171,143,0.4)",
                                }}>
                                    <span style={{ fontSize: 11, fontWeight: 700, color: "#6e5c53", letterSpacing: "0.1em", textTransform: "uppercase", fontFamily: "var(--font-sans)" }}>
                                        Total
                                    </span>
                                    <span style={{ fontFamily: "var(--font-display)", fontSize: 22, color: "#1d1816", letterSpacing: "-0.02em" }}>
                                        Rp {cartTotal.toLocaleString("id-ID")}
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div style={{ display: "flex", gap: 10, marginTop: 24 }}>
                            <button
                                onClick={() => setStep("form")}
                                disabled={isLoading}
                                style={{
                                    flex: 0.8, padding: "15px",
                                    borderRadius: 12, border: "2px solid #e0d4cc",
                                    background: "transparent", color: "#6e5c53",
                                    fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase",
                                    cursor: isLoading ? "not-allowed" : "pointer",
                                    opacity: isLoading ? 0.5 : 1, transition: "all 0.3s ease",
                                    fontFamily: "var(--font-sans)",
                                }}
                            >
                                Ubah
                            </button>
                            <button
                                onClick={handleCheckout}
                                disabled={isLoading}
                                style={{
                                    flex: 1.2, padding: "15px",
                                    borderRadius: 12, border: "none",
                                    background: "#1d1816", color: "#fff",
                                    fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase",
                                    display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                                    boxShadow: "0 8px 24px rgba(29,24,22,0.25)",
                                    cursor: isLoading ? "not-allowed" : "pointer",
                                    opacity: isLoading ? 0.7 : 1, transition: "all 0.3s ease",
                                    fontFamily: "var(--font-sans)",
                                }}
                                onMouseEnter={e => { if (!isLoading) { e.currentTarget.style.background = "#a67c52"; e.currentTarget.style.transform = "translateY(-2px)"; } }}
                                onMouseLeave={e => { if (!isLoading) { e.currentTarget.style.background = "#1d1816"; e.currentTarget.style.transform = "translateY(0)"; } }}
                            >
                                {isLoading ? (
                                    <>
                                        <svg style={{ animation: "spin 1s linear infinite", width: 14, height: 14 }} fill="none" viewBox="0 0 24 24">
                                            <circle style={{ opacity: 0.25 }} cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                            <path style={{ opacity: 0.75 }} fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                        </svg>
                                        Proses...
                                    </>
                                ) : (
                                    <>
                                        Bayar Sekarang
                                        <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                        </svg>
                                    </>
                                )}
                            </button>
                        </div>
                    </>
                )}
            </div>

            <style jsx global>{`
                body.checkout-modal-open {
                    overflow: hidden !important;
                }

                body.checkout-modal-open .site-navbar-shell,
                body.checkout-modal-open .site-navbar-dropdown {
                    opacity: 0 !important;
                    visibility: hidden !important;
                    pointer-events: none !important;
                }

                @media (max-width: 560px) {
                    .checkout-modal-backdrop {
                        padding: 16px !important;
                    }

                    .checkout-modal-panel {
                        max-height: calc(100dvh - 32px) !important;
                        padding: 32px 24px 28px !important;
                        border-radius: 24px !important;
                    }

                    .checkout-modal-title {
                        padding-right: 52px !important;
                        font-size: clamp(26px, 8vw, 30px) !important;
                        line-height: 1.08 !important;
                    }
                }

                @media (max-width: 360px) {
                    .checkout-modal-panel {
                        padding-inline: 20px !important;
                    }

                    .checkout-modal-title {
                        font-size: 25px !important;
                    }
                }
            `}</style>
        </div>
    );
}
