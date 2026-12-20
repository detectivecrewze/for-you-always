// Local-only adapter: the DOKU test token stays on the Next.js server.
const SANDBOX_ORIGIN = process.env.DOKU_SANDBOX_ORIGIN || "https://fya-doku-sandbox.aldoramadhan16.workers.dev";
const INVOICE_PATTERN = /^(?:FYASB[0-9A-F]{24}|ORDER-[A-Z]{3,8}-[0-9]{13}[0-9A-F]{3})$/;

function disabled() {
    return process.env.NODE_ENV !== "development" ||
        process.env.NEXT_PUBLIC_CHECKOUT_PROVIDER !== "doku-sandbox" ||
        !process.env.DOKU_SANDBOX_ACCESS_TOKEN;
}

async function forward(path: string, method: "GET" | "POST", payload?: unknown) {
    if (disabled()) {
        return Response.json({ error: "DOKU sandbox hanya aktif pada storefront lokal." }, { status: 503 });
    }

    try {
        const upstream = await fetch(`${SANDBOX_ORIGIN}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${process.env.DOKU_SANDBOX_ACCESS_TOKEN}`,
                ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
            },
            ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
            cache: "no-store",
            signal: AbortSignal.timeout(20000),
        });
        const data = await upstream.json();
        return Response.json(data, {
            status: upstream.status,
            headers: { "Cache-Control": "no-store" },
        });
    } catch {
        return Response.json({ error: "Worker DOKU sandbox belum dapat dihubungi. Coba lagi." }, {
            status: 502,
            headers: { "Cache-Control": "no-store" },
        });
    }
}

export async function GET(request: Request) {
    const invoice = new URL(request.url).searchParams.get("invoice") || "";
    if (!INVOICE_PATTERN.test(invoice)) {
        return Response.json({ error: "Invoice sandbox tidak valid." }, { status: 400 });
    }
    return forward(`/api/orders/${invoice}`, "GET");
}

export async function POST(request: Request) {
    let input: Record<string, unknown>;
    try {
        input = await request.json();
    } catch {
        return Response.json({ error: "Permintaan tidak valid." }, { status: 400 });
    }
    if (input.action === "checkout") {
        const { idempotency_key, items, customer } = input;
        return forward("/api/checkout", "POST", { idempotency_key, items, customer, return_to_local: true });
    }
    if ((input.action === "reconcile" || input.action === "fulfill") &&
        typeof input.invoice === "string" && INVOICE_PATTERN.test(input.invoice)) {
        return forward(`/api/orders/${input.invoice}/${input.action}`, "POST");
    }
    return Response.json({ error: "Aksi sandbox tidak valid." }, { status: 400 });
}
