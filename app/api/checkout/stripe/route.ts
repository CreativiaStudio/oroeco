import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { DECEMBER_PICKUP_ONLY } from "@/lib/brandPolicy";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { getServiceSupabase } from "@/lib/supabase";
import {
  getLineDisplayName,
  getProductVariants,
  hasProductVariants,
} from "@/lib/variants";
import {
  FREE_SHIPPING_THRESHOLD,
  STANDARD_SHIPPING_COST,
  getStripeClient,
  isStripeConfigured,
} from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CheckoutItemInput {
  id?: string;
  sku?: string;
  variantId?: string;
  quantity: number;
}

interface CheckoutRequestBody {
  items?: CheckoutItemInput[];
  deliveryMethod?: "shipping" | "pickup";
  customer?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    address?: string;
    city?: string;
    postalCode?: string;
    province?: string;
    notes?: string;
  };
  invoice?: {
    requested?: boolean;
    customerType?: "b2c" | "b2b";
    companyName?: string;
    fiscalCode?: string;
    vatNumber?: string;
    sdiCode?: string;
    pec?: string;
  };
}

function cleanStr(val: unknown, max = 140): string {
  return String(val ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const ALLOWED_CHECKOUT_HOSTS = new Set([
  "www.oroeco.it",
  "oroeco.it",
  "oroeco.vercel.app",
  "localhost:3000",
  "127.0.0.1:3000",
]);

function resolveOrigin(req: Request): string {
  const envOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (envOrigin && /^https?:\/\//i.test(envOrigin)) return envOrigin;
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").trim().toLowerCase();
  if (host && ALLOWED_CHECKOUT_HOSTS.has(host)) {
    const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${host}`;
  }
  return "https://www.oroeco.it";
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit("checkout_stripe", ip, {
    limit: 15,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Troppi tentativi di checkout. Attendi qualche minuto." },
      { status: 429 },
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Gateway pagamenti Stripe in corso di attivazione. Puoi concludere subito il tuo ordine tramite Concierge WhatsApp.",
      },
      { status: 503 },
    );
  }

  let body: CheckoutRequestBody;
  try {
    body = (await req.json()) as CheckoutRequestBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Dati ordine non validi." }, { status: 400 });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0 || rawItems.length > 30) {
    return NextResponse.json(
      { ok: false, error: "Il carrello è vuoto o supera il limite articoli per singolo ordine." },
      { status: 400 },
    );
  }

  const deliveryMethod = DECEMBER_PICKUP_ONLY
    ? "pickup"
    : body.deliveryMethod === "pickup"
      ? "pickup"
      : "shipping";
  const firstName = cleanStr(body.customer?.firstName, 60);
  const lastName = cleanStr(body.customer?.lastName, 60);
  const email = cleanStr(body.customer?.email, 120).toLowerCase();
  const phone = cleanStr(body.customer?.phone, 40);
  const address = cleanStr(body.customer?.address, 120);
  const city = cleanStr(body.customer?.city, 80);
  const postalCode = cleanStr(body.customer?.postalCode, 16);
  const province = cleanStr(body.customer?.province, 10).toUpperCase();

  if (!firstName || !lastName || !email || !email.includes("@") || !phone) {
    return NextResponse.json(
      { ok: false, error: "Compila nome, cognome, email valida e telefono per procedere." },
      { status: 400 },
    );
  }

  if (deliveryMethod === "shipping" && (!address || !city || !postalCode)) {
    return NextResponse.json(
      { ok: false, error: "Inserisci indirizzo completo, CAP e città per la spedizione assicurata." },
      { status: 400 },
    );
  }

  // Merge duplicate item entries by (id || sku) + variantId
  const qtyByKey = new Map<
    string,
    { id?: string; sku?: string; variantId?: string; quantity: number }
  >();
  for (const item of rawItems) {
    const qty = Math.floor(Number(item?.quantity) || 0);
    if (qty < 1 || qty > 20) {
      return NextResponse.json({ ok: false, error: "Quantità articolo non valida." }, { status: 400 });
    }
    const id = cleanStr(item?.id, 80) || undefined;
    const sku = cleanStr(item?.sku, 80) || undefined;
    const variantId = cleanStr(item?.variantId, 80) || undefined;
    const baseKey = id || sku;
    if (!baseKey) {
      return NextResponse.json({ ok: false, error: "Identificativo prodotto mancante." }, { status: 400 });
    }
    const key = variantId ? `${baseKey}::${variantId}` : baseKey;
    const prev = qtyByKey.get(key);
    qtyByKey.set(key, { id, sku, variantId, quantity: (prev?.quantity || 0) + qty });
  }

  try {
    const sb = getServiceSupabase();
    const entries = Array.from(qtyByKey.values());
    const ids = [...new Set(entries.map((e) => e.id).filter(Boolean) as string[])];
    const skus = [...new Set(entries.map((e) => e.sku).filter(Boolean) as string[])];

    const CHECKOUT_COLUMNS = "id,sku,barcode,name,brand_name,price,in_stock,stock_quantity,approval_status,images,attributes";
    const [byIdsRes, bySkusRes] = await Promise.all([
      ids.length > 0
        ? sb.from("oroeco_products").select(CHECKOUT_COLUMNS).in("id", ids)
        : Promise.resolve({ data: [], error: null }),
      skus.length > 0
        ? sb.from("oroeco_products").select(CHECKOUT_COLUMNS).in("sku", skus)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (byIdsRes.error) throw byIdsRes.error;
    if (bySkusRes.error) throw bySkusRes.error;

    const mergedById = new Map<string, any>();
    for (const p of [...(byIdsRes.data || []), ...(bySkusRes.data || [])]) {
      mergedById.set(String(p.id), p);
    }
    const rows = Array.from(mergedById.values());
    const byId = new Map(rows.map((p) => [String(p.id), p]));
    const bySku = new Map(rows.map((p) => [String(p.sku), p]));

    // Verifica somma quantità totali per prodotto quando sono presenti più varianti dello stesso SKU
    const totalQtyByProdId = new Map<string, number>();

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];
    const metaCart: Array<{ id: string; sku: string; qty: number; variantId?: string }> = [];
    let subtotal = 0;

    for (const entry of entries) {
      const prod = (entry.id && byId.get(entry.id)) || (entry.sku && bySku.get(entry.sku));
      if (!prod || prod.approval_status !== "approved") {
        return NextResponse.json(
          { ok: false, error: `Articolo non disponibile per la vendita online (${entry.sku || entry.id}).` },
          { status: 400 },
        );
      }

      const prodId = String(prod.id);
      const nextProdTotal = (totalQtyByProdId.get(prodId) || 0) + entry.quantity;
      totalQtyByProdId.set(prodId, nextProdTotal);

      if (!prod.in_stock || Number(prod.stock_quantity || 0) < nextProdTotal) {
        return NextResponse.json(
          { ok: false, error: `Disponibilità insufficiente per "${prod.name}".` },
          { status: 409 },
        );
      }

      let selectedVariant: ReturnType<typeof getProductVariants>[number] | undefined;
      if (hasProductVariants(prod)) {
        const variants = getProductVariants(prod);
        if (!entry.variantId) {
          return NextResponse.json(
            { ok: false, error: `Seleziona la variante desiderata per "${prod.name}".` },
            { status: 400 },
          );
        }
        selectedVariant = variants.find((v) => v.id === entry.variantId);
        if (!selectedVariant) {
          return NextResponse.json(
            { ok: false, error: `Variante non valida per "${prod.name}".` },
            { status: 400 },
          );
        }
        if (selectedVariant.stock < entry.quantity) {
          return NextResponse.json(
            {
              ok: false,
              error: `Disponibilità insufficiente per "${prod.name}" (Modello: ${selectedVariant.label}).`,
            },
            { status: 409 },
          );
        }
      }

      const unitPriceEur = Number(prod.price);
      if (!Number.isFinite(unitPriceEur) || unitPriceEur <= 0) {
        return NextResponse.json(
          { ok: false, error: `Prezzo non valido per "${prod.name}".` },
          { status: 400 },
        );
      }

      subtotal += unitPriceEur * entry.quantity;
      const firstImage = Array.isArray(prod.images) ? prod.images.find((u: string) => /^https?:\/\//i.test(u)) : undefined;
      const lineImage =
        selectedVariant?.image && /^https?:\/\//i.test(selectedVariant.image)
          ? selectedVariant.image
          : firstImage;
      const lineName = getLineDisplayName(String(prod.name), selectedVariant?.label).slice(0, 120);
      const lineDesc = selectedVariant
        ? `${prod.brand_name} · Modello: ${selectedVariant.label} · Cod. ${prod.sku}`
        : `${prod.brand_name} · Cod. ${prod.sku}`;

      lineItems.push({
        quantity: entry.quantity,
        price_data: {
          currency: "eur",
          unit_amount: Math.round(unitPriceEur * 100),
          product_data: {
            name: lineName,
            description: lineDesc.slice(0, 200),
            ...(lineImage ? { images: [lineImage] } : {}),
            metadata: {
              sku: String(prod.sku),
              productId: prodId,
              ...(selectedVariant ? { variantId: selectedVariant.id, variantLabel: selectedVariant.label } : {}),
            },
          },
        },
      });

      metaCart.push({
        id: prodId,
        sku: String(prod.sku),
        qty: entry.quantity,
        ...(selectedVariant ? { variantId: selectedVariant.id } : {}),
      });
    }

    const freeShipping = deliveryMethod === "pickup" || subtotal >= FREE_SHIPPING_THRESHOLD;
    const shippingFee = freeShipping ? 0 : STANDARD_SHIPPING_COST;

    if (shippingFee > 0) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: Math.round(shippingFee * 100),
          product_data: {
            name: "Spedizione Assicurata & Confezione Regalo ORO&CO",
            description: "Corriere portavalori assicurato in tutta Italia",
          },
        },
      });
    }

    const wantsInvoice = Boolean(body.invoice?.requested);
    const customerType = wantsInvoice && body.invoice?.customerType === "b2b" ? "b2b" : "b2c";
    const origin = resolveOrigin(req);
    const stripe = getStripeClient();

    // Compact JSON strings respecting Stripe's 500-char metadata value cap
    const cartMeta = JSON.stringify(
      metaCart.map((m) =>
        m.variantId ? { s: m.sku, q: m.qty, v: m.variantId } : { s: m.sku, q: m.qty },
      ),
    );
    const customerMeta = JSON.stringify({
      fn: firstName.slice(0, 40),
      ln: lastName.slice(0, 40),
      em: email.slice(0, 80),
      ph: phone.slice(0, 25),
      ad: address.slice(0, 80),
      ct: city.slice(0, 50),
      cp: postalCode.slice(0, 10),
      pr: province.slice(0, 4),
    });
    const invoiceMeta = wantsInvoice
      ? JSON.stringify({
          inv: 1,
          tp: customerType,
          cn: cleanStr(body.invoice?.companyName, 70),
          fc: cleanStr(body.invoice?.fiscalCode, 20).toUpperCase(),
          vat: cleanStr(body.invoice?.vatNumber, 20),
          sdi: cleanStr(body.invoice?.sdiCode, 10).toUpperCase(),
          pec: cleanStr(body.invoice?.pec, 80).toLowerCase(),
        })
      : JSON.stringify({ inv: 0 });

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      locale: "it",
      customer_email: email,
      line_items: lineItems,
      billing_address_collection: wantsInvoice ? "required" : "auto",
      allow_promotion_codes: true,
      ...(deliveryMethod === "shipping"
        ? {
            payment_intent_data: {
              shipping: {
                name: `${firstName} ${lastName}`.trim(),
                ...(phone ? { phone } : {}),
                address: {
                  line1: address,
                  city,
                  postal_code: postalCode,
                  ...(province ? { state: province } : {}),
                  country: "IT",
                },
              },
            },
          }
        : {}),
      success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/checkout/cancel`,
      metadata: {
        deliveryMethod,
        cart: cartMeta.slice(0, 500),
        customer: customerMeta.slice(0, 500),
        invoice: invoiceMeta.slice(0, 500),
        notes: cleanStr(body.customer?.notes, 200),
      },
    });

    if (!session.url) {
      throw new Error("URL sessione Stripe non restituito.");
    }

    return NextResponse.json({ ok: true, url: session.url, sessionId: session.id });
  } catch (err) {
    console.error("[API Checkout Stripe] Errore creazione sessione:", err);
    return NextResponse.json(
      { ok: false, error: "Errore temporaneo durante l'avvio del pagamento Stripe. Riprova tra qualche istante." },
      { status: 500 },
    );
  }
}
