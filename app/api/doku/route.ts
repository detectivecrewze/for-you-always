// Server-side adapter: the live gateway token never reaches the browser.
const GATEWAY_ORIGIN = "https://fya-doku-gateway.aldoramadhan16.workers.dev";
const INVOICE_PATTERN = /^(?:FYADK[0-9A-F]{24}|ORDER-[A-Z]{3,8}-[0-9]{13}[0-9A-F]{3})$/;

async function forward(path: string, method: "GET" | "POST", payload?: unknown) {
    if (!process.env.DOKU_GATEWAY_ACCESS_TOKEN) {
        return Response.json({ error: "Gateway DOKU belum aktif." }, { status: 503 });
    }
    try {
        const upstream = await fetch(`${GATEWAY_ORIGIN}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${process.env.DOKU_GATEWAY_ACCESS_TOKEN}`,
                ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
            },
            ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
            cache: "no-store",
            signal: AbortSignal.timeout(20000),
        });
        const data = await upstream.json();
        return Response.json(data, { status: upstream.status,
            headers: { "Cache-Control": "no-store" } });
    } catch {
        return Response.json({ error: "Gateway DOKU belum dapat dihubungi. Coba lagi." }, {
            status: 502, headers: { "Cache-Control": "no-store" },
        });
    }
}

export async function GET(request: Request) {
    const invoice = new URL(request.url).searchParams.get("invoice") || "";
    if (!INVOICE_PATTERN.test(invoice)) {
        return Response.json({ error: "Nomor pesanan DOKU tidak valid." }, { status: 400 });
    }
    return forward(`/api/orders/${invoice}`, "GET");
}

export async function POST(request: Request) {
    let input: Record<string, unknown>;
    try { input = await request.json(); }
    catch { return Response.json({ error: "Permintaan tidak valid." }, { status: 400 }); }
    if (input.action === "checkout") {
        if (process.env.NEXT_PUBLIC_CHECKOUT_PROVIDER !== "doku") {
            return Response.json({ error: "Checkout DOKU belum aktif." }, { status: 503 });
        }
        const { idempotency_key, items, customer, shipping } = input;
        return forward("/api/checkout", "POST", { idempotency_key, items, customer,
            ...(shipping ? { shipping } : {}) });
    }
    if ((input.action === "reconcile" || input.action === "fulfill") && typeof input.invoice === "string" &&
        INVOICE_PATTERN.test(input.invoice)) {
        return forward(`/api/orders/${input.invoice}/${input.action}`, "POST");
    }
    return Response.json({ error: "Aksi DOKU tidak valid." }, { status: 400 });
}
