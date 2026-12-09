import crypto from "crypto";
import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { getServiceSupabase } from "@/lib/supabase";

const ALLOWED_EVENTS = new Set([
  "page_view",
  "view_item_list",
  "view_item",
  "add_to_cart",
  "remove_from_cart",
  "begin_checkout",
  "purchase",
  "generate_lead",
  "contact",
  "search",
]);

const ALLOWED_CHANNELS = new Set([
  "google_paid",
  "instagram_paid",
  "facebook_paid",
  "instagram_organic",
  "facebook_organic",
  "google_organic",
  "email",
  "referral",
  "direct",
  "other",
]);

const INTERNAL_HOSTS = new Set(["oroeco.it", "www.oroeco.it", "oroeco.vercel.app", "localhost", "127.0.0.1"]);
const BOT_UA_REGEX = /(bot|crawler|spider|headless|lighthouse|pingdom|uptime|slurp|bingpreview|facebookexternalhit|whatsapp)/i;

function extractPagePath(rawUrl: unknown, fallbackPath: unknown): string {
  const candidates = [fallbackPath, rawUrl];
  for (const cand of candidates) {
    if (typeof cand !== "string" || !cand.trim()) continue;
    const trimmed = cand.trim();
    if (trimmed.startsWith("/")) {
      return trimmed.split(/[?#]/)[0].slice(0, 180) || "/";
    }
    try {
      const parsed = new URL(trimmed);
      return (parsed.pathname || "/").slice(0, 180);
    } catch {
      // ignore invalid URL
    }
  }
  return "/";
}

function extractReferrerHost(rawReferrer: unknown): string | null {
  if (typeof rawReferrer !== "string" || !rawReferrer.trim()) return null;
  try {
    const host = new URL(rawReferrer.trim()).hostname.toLowerCase().slice(0, 120);
    if (!host || INTERNAL_HOSTS.has(host)) return null;
    return host;
  } catch {
    return null;
  }
}

function resolveDeviceType(rawDevice: unknown, userAgent: string): "mobile" | "tablet" | "desktop" {
  if (rawDevice === "mobile" || rawDevice === "tablet" || rawDevice === "desktop") {
    return rawDevice;
  }
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(userAgent)) return "tablet";
  if (/mobi|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(userAgent)) return "mobile";
  return "desktop";
}

function cleanStr(val: unknown, max: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.replace(/\s+/g, " ").trim().slice(0, max);
  return trimmed || null;
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit("tracking_event", ip, {
    limit: 120,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json({ success: false, error: "Too many events" }, { status: 429 });
  }

  try {
    const rawBody = await req.text();
    if (!rawBody) {
      return NextResponse.json({ success: true, received: false }, { status: 200 });
    }
    if (rawBody.length > 10240) {
      return NextResponse.json({ success: false, error: "Payload too large" }, { status: 413 });
    }

    const userAgent = (req.headers.get("user-agent") || "").slice(0, 300);
    if (BOT_UA_REGEX.test(userAgent)) {
      return NextResponse.json({ success: true, ignored: "bot" }, { status: 200 });
    }

    const data = JSON.parse(rawBody);
    const eventName = String(data?.eventName || "").trim();
    if (!ALLOWED_EVENTS.has(eventName)) {
      return NextResponse.json({ success: false, error: "Invalid eventName" }, { status: 400 });
    }

    const pagePath = extractPagePath(data?.url, data?.payload?.pagePath);
    if (pagePath.startsWith("/admin") || pagePath.startsWith("/api")) {
      return NextResponse.json({ success: true, ignored: "internal_path" }, { status: 200 });
    }

    // Riduce traffico DB/egress: view_item_list è già inviato a GA4/GTM lato client senza saturare Supabase
    if (eventName === "view_item_list") {
      return NextResponse.json({
        success: true,
        event: eventName,
        tracked: true,
        sampled: "skipped_list",
      });
    }

    const hashedIp = crypto
      .createHash("sha256")
      .update(`${ip}-oroeco-privacy-salt`)
      .digest("hex")
      .slice(0, 24);

    const visitorId =
      cleanStr(data?.visitorId, 80) || `anon_${hashedIp}`;
    const sessionId = cleanStr(data?.sessionId, 80);
    const eventId = cleanStr(data?.eventId, 100);
    const attr = data?.attribution && typeof data.attribution === "object" ? data.attribution : {};
    const rawChannel = String(attr?.traffic_channel || "direct").trim();
    const trafficChannel = ALLOWED_CHANNELS.has(rawChannel) ? rawChannel : "direct";
    const referrerHost = extractReferrerHost(data?.referrer || attr?.referrer);
    const deviceType = resolveDeviceType(data?.payload?.deviceType, userAgent);

    const payload = data?.payload && typeof data.payload === "object" ? data.payload : {};
    const prodObj = payload?.product && typeof payload.product === "object" ? payload.product : {};

    const productSku = cleanStr(prodObj?.item_id || payload?.sku, 80);
    const productName = cleanStr(prodObj?.item_name || payload?.name, 160);
    const productBrand = cleanStr(prodObj?.item_brand || payload?.brand, 80);
    const productCategory = cleanStr(prodObj?.item_category || payload?.category, 60);

    const rawVal = Number(payload?.totalValue ?? payload?.value ?? payload?.total ?? prodObj?.price);
    const eventValue =
      Number.isFinite(rawVal) && rawVal >= 0 && rawVal <= 1000000
        ? Number(rawVal.toFixed(2))
        : null;

    const consentCategories =
      data?.consentCategories && typeof data.consentCategories === "object"
        ? data.consentCategories
        : {};

    const safeMeta: Record<string, string | number> = {};
    if (typeof payload?.method === "string") safeMeta.method = payload.method.slice(0, 40);
    if (typeof payload?.leadType === "string") safeMeta.leadType = payload.leadType.slice(0, 60);
    if (typeof payload?.service === "string") safeMeta.service = payload.service.slice(0, 100);
    if (typeof payload?.listName === "string") safeMeta.listName = payload.listName.slice(0, 80);
    if (typeof payload?.quantity === "number" && Number.isFinite(payload.quantity)) {
      safeMeta.quantity = Math.max(0, Math.min(100, Math.floor(payload.quantity)));
    }

    try {
      const sb = getServiceSupabase();
      const { error: dbErr } = await sb.from("oroeco_analytics_events").insert({
        event_name: eventName,
        event_id: eventId,
        visitor_id: visitorId,
        session_id: sessionId,
        page_path: pagePath,
        referrer_host: referrerHost,
        traffic_channel: trafficChannel,
        utm_source: cleanStr(attr?.utm_source, 80),
        utm_medium: cleanStr(attr?.utm_medium, 80),
        utm_campaign: cleanStr(attr?.utm_campaign, 120),
        device_type: deviceType,
        product_sku: productSku,
        product_name: productName,
        product_brand: productBrand,
        product_category: productCategory,
        event_value: eventValue,
        consent_analytics: Boolean(consentCategories?.analytics),
        consent_marketing: Boolean(consentCategories?.marketing),
        metadata: safeMeta,
      });
      if (dbErr) {
        console.warn("[Tracking DB Insert Warning]", dbErr.message);
      }
    } catch (dbEx) {
      console.warn("[Tracking DB Exception]", dbEx instanceof Error ? dbEx.message : dbEx);
    }

    // Inoltro Meta CAPI solo se consenso marketing esplicito e credenziali presenti
    const metaPixelId = process.env.META_PIXEL_ID;
    const metaAccessToken = process.env.META_CAPI_TOKEN;

    if (consentCategories?.marketing && metaPixelId && metaAccessToken) {
      const mappedMetaEvent =
        eventName === "view_item"
          ? "ViewContent"
          : eventName === "add_to_cart"
            ? "AddToCart"
            : eventName === "begin_checkout"
              ? "InitiateCheckout"
              : eventName === "purchase"
                ? "Purchase"
                : eventName === "generate_lead"
                  ? "Lead"
                  : eventName === "contact"
                    ? "Contact"
                    : "PageView";

      fetch(`https://graph.facebook.com/v19.0/${metaPixelId}/events?access_token=${metaAccessToken}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: [
            {
              event_name: mappedMetaEvent,
              event_time: Math.floor(Date.now() / 1000),
              event_id: eventId || undefined,
              action_source: "website",
              event_source_url: typeof data?.url === "string" ? data.url.slice(0, 300) : undefined,
              user_data: {
                client_ip_address: ip === "unknown" ? undefined : ip,
                client_user_agent: userAgent,
                external_id: [hashedIp],
              },
              custom_data: eventValue !== null ? { value: eventValue, currency: "EUR" } : undefined,
            },
          ],
        }),
      }).catch((err) => console.error("[Meta CAPI Error]", err.message));
    }

    return NextResponse.json({
      success: true,
      event: eventName,
      tracked: true,
    });
  } catch (err) {
    console.error("[Tracking Event API Error]", err instanceof Error ? err.message : err);
    return NextResponse.json({ success: false, error: "Unable to record event" }, { status: 400 });
  }
}
