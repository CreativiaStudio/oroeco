import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { getServiceSupabase } from "@/lib/supabase";

const N8N_WEBHOOK_URL = "https://n8n.creativiastudio.com/webhook/master-creativia-os";
const OROECO_CLIENT_ID = "eacac2ff-b40b-42f4-8365-ca75eaed6246";

const VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{8,80}$/;
const ALLOWED_CART_STATUSES = new Set(["active", "abandoned", "converted"]);

function cleanStr(val: unknown, max: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.replace(/\s+/g, " ").trim().slice(0, max);
  return trimmed || null;
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit("cart_sync", ip, {
    limit: 30,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const visitorId = String(body?.visitorId || "").trim();
    const consentId = cleanStr(body?.consentId, 80);
    const emailRaw = cleanStr(body?.email, 120)?.toLowerCase() ?? null;
    const email = emailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : null;
    const phone = cleanStr(body?.phone, 32);
    const rawStatus = String(body?.status || "active").trim();
    const status = ALLOWED_CART_STATUSES.has(rawStatus) ? rawStatus : "active";

    if (!VISITOR_ID_REGEX.test(visitorId)) {
      return NextResponse.json({ success: false, error: "Invalid visitorId" }, { status: 400 });
    }

    const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];
    const safeItems = rawItems.map((it: any) => {
      const qty = Math.max(1, Math.min(20, Math.floor(Number(it?.quantity) || 1)));
      const priceVal = Number(it?.product?.price ?? it?.price ?? 0);
      const safePrice = Number.isFinite(priceVal) && priceVal >= 0 && priceVal <= 250000 ? priceVal : 0;
      const name = String(it?.product?.name || it?.name || "").slice(0, 140);
      const sku = String(it?.product?.sku || it?.sku || "").slice(0, 60);
      const brand = String(it?.product?.brand || it?.brand || "").slice(0, 80);
      const id = String(it?.product?.id || it?.id || "").slice(0, 80);
      const images = Array.isArray(it?.product?.images)
        ? it.product.images.filter((u: unknown) => typeof u === "string").slice(0, 1)
        : [];

      return {
        quantity: qty,
        ...(it?.variantId ? { variantId: String(it.variantId).slice(0, 80) } : {}),
        ...(it?.variantLabel ? { variantLabel: String(it.variantLabel).slice(0, 80) } : {}),
        product: { id, sku, name, brand, price: safePrice, images },
      };
    });

    const rawSubtotal = Number(body?.subtotal ?? 0);
    const subtotal =
      Number.isFinite(rawSubtotal) && rawSubtotal >= 0 && rawSubtotal <= 1000000
        ? Number(rawSubtotal.toFixed(2))
        : 0;

    const sb = getServiceSupabase();

    const { data: existingCart } = await sb
      .from("oroeco_abandoned_carts")
      .select("id, status, synced_to_n8n")
      .eq("visitor_id", visitorId)
      .neq("status", "converted")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let cartId = existingCart?.id;
    let syncedToN8n = existingCart?.synced_to_n8n || false;
    const itemCount = safeItems.reduce((acc: number, curr: any) => acc + (curr.quantity || 1), 0);

    if (cartId) {
      await sb
        .from("oroeco_abandoned_carts")
        .update({
          consent_id: consentId,
          email,
          phone,
          items: safeItems,
          item_count: itemCount,
          subtotal,
          status,
          last_activity_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", cartId);
    } else {
      const { data: inserted } = await sb
        .from("oroeco_abandoned_carts")
        .insert({
          visitor_id: visitorId,
          consent_id: consentId,
          email,
          phone,
          items: safeItems,
          item_count: itemCount,
          subtotal,
          status,
          synced_to_n8n: false,
        })
        .select("id")
        .single();

      cartId = inserted?.id;
    }

    const shouldSyncN8n =
      Boolean(email || phone || status === "abandoned") && !syncedToN8n && safeItems.length > 0;

    if (shouldSyncN8n) {
      try {
        const n8nRes = await fetch(N8N_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            client_slug: "oroeco",
            client_id: OROECO_CLIENT_ID,
            event_type: "abandoned_cart_sync",
            cart_id: cartId,
            visitor_id: visitorId,
            email,
            phone,
            subtotal,
            items_count: itemCount,
            items: safeItems.map((it: any) => ({
              sku: it.product?.sku,
              name: it.product?.name,
              brand: it.product?.brand,
              price: it.product?.price,
              quantity: it.quantity,
            })),
            timestamp: new Date().toISOString(),
          }),
        });

        if (n8nRes.ok && cartId) {
          syncedToN8n = true;
          await sb
            .from("oroeco_abandoned_carts")
            .update({ synced_to_n8n: true })
            .eq("id", cartId);
        }
      } catch (n8nErr) {
        console.warn("[N8N Abandoned Cart Webhook Error]", n8nErr instanceof Error ? n8nErr.message : n8nErr);
      }
    }

    return NextResponse.json({
      success: true,
      cartId,
      syncedToN8n,
    });
  } catch (err) {
    console.error("[API Cart Sync Error]", err);
    return NextResponse.json({ success: false, error: "Cart sync failed" }, { status: 500 });
  }
}
