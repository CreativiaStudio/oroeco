import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

type RangeKey = "launch" | "today" | "7d" | "30d" | "90d" | "all";

const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  google_organic: "Google Organico",
  google_paid: "Google Ads",
  instagram_organic: "Instagram Organico",
  instagram_paid: "Instagram Ads",
  facebook_organic: "Facebook Organico",
  facebook_paid: "Facebook Ads",
  direct: "Accesso Diretto",
  referral: "Link Esterni / Referral",
  email: "Email / Newsletter",
  other: "Altri Canali",
};

const LAUNCH_DATE_ISO = "2026-12-07T00:00:00.000Z";

function resolveStartDate(range: string | null): { key: RangeKey; startIso: string | null; days: number } {
  const now = new Date();
  switch (range) {
    case "launch": {
      const launchDate = new Date(LAUNCH_DATE_ISO);
      const diffDays = Math.max(3, Math.ceil((now.getTime() - launchDate.getTime()) / (24 * 60 * 60 * 1000)));
      return { key: "launch", startIso: LAUNCH_DATE_ISO, days: diffDays };
    }
    case "today": {
      const start = new Date(now);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "today", startIso: start.toISOString(), days: 1 };
    }
    case "7d": {
      const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "7d", startIso: start.toISOString(), days: 7 };
    }
    case "90d": {
      const start = new Date(now.getTime() - 89 * 24 * 60 * 60 * 1000);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "90d", startIso: start.toISOString(), days: 90 };
    }
    case "all":
      return { key: "all", startIso: null, days: 30 };
    case "30d":
    default: {
      const start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "30d", startIso: start.toISOString(), days: 30 };
    }
  }
}

function toDayKey(iso: string): string {
  return String(iso || "").slice(0, 10);
}

export async function GET(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const { key: rangeKey, startIso, days } = resolveStartDate(searchParams.get("range"));
    const sb = getServiceSupabase();

    // Pagina gli eventi analytics nel periodo fino a 10.000 righe
    const eventsPromise = (async () => {
      const all: any[] = [];
      const PAGE = 1000;
      for (let offset = 0; offset < 10000; offset += PAGE) {
        let q = sb
          .from("oroeco_analytics_events")
          .select(
            "event_name,visitor_id,session_id,page_path,traffic_channel,device_type,product_sku,product_name,product_brand,event_value,metadata,created_at",
          )
          .order("created_at", { ascending: false })
          .range(offset, offset + PAGE - 1);
        if (startIso) q = q.gte("created_at", startIso);
        const { data, error } = await q;
        if (error) {
          console.error("[API Admin Analytics] Errore oroeco_analytics_events:", error.message);
          break;
        }
        if (!data || data.length === 0) break;
        all.push(...data);
        if (data.length < PAGE) break;
      }
      return all;
    })();

    const cartsPromise = sb
      .from("oroeco_abandoned_carts")
      .select("id,visitor_id,email,phone,items,item_count,subtotal,status,synced_to_n8n,last_activity_at,created_at")
      .not("visitor_id", "like", "vid_test_%")
      .order("last_activity_at", { ascending: false })
      .limit(500);

    let salesQuery = sb
      .from("oroeco_sales")
      .select("id,sale_number,sale_type,payment_method,total_amount,status,created_at")
      .eq("status", "completed")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (startIso) salesQuery = salesQuery.gte("created_at", startIso);

    let consentsQuery = sb
      .from("oroeco_cookie_consents")
      .select("visitor_id,categories,created_at")
      .order("created_at", { ascending: false })
      .limit(5000);
    if (startIso) consentsQuery = consentsQuery.gte("created_at", startIso);

    let appointmentsQuery = sb
      .from("oroeco_audit_log")
      .select("id", { count: "exact", head: true })
      .eq("category", "CRM")
      .eq("action", "APPOINTMENT_BOOKED");
    if (startIso) appointmentsQuery = appointmentsQuery.gte("created_at", startIso);

    const [events, cartsRes, salesRes, consentsRes, appointmentsRes] = await Promise.all([
      eventsPromise,
      cartsPromise,
      salesQuery,
      consentsQuery,
      appointmentsQuery,
    ]);

    const visitorsSet = new Set<string>();
    const sessionsSet = new Set<string>();
    const pdpVisitors = new Set<string>();
    const cartVisitors = new Set<string>();
    const checkoutVisitors = new Set<string>();
    const buyerVisitors = new Set<string>();

    let pageViews = 0;
    let productViews = 0;
    let addToCartCount = 0;
    let checkoutCount = 0;
    let whatsappClicks = 0;
    let phoneClicks = 0;
    let leadEventsCount = 0;

    const channelMap = new Map<string, { visitors: Set<string>; events: number }>();
    const deviceVisitors = {
      mobile: new Set<string>(),
      desktop: new Set<string>(),
      tablet: new Set<string>(),
    };
    const pageStats = new Map<string, { views: number; visitors: Set<string> }>();
    const productStats = new Map<string, { sku: string; name: string; brand: string; views: number; addToCart: number }>();
    const brandStats = new Map<string, { brand: string; views: number; addToCart: number }>();
    const dailyMap = new Map<
      string,
      { visitors: Set<string>; pageViews: number; productViews: number; addToCart: number }
    >();

    for (const ev of events) {
      const visitorId = String(ev.visitor_id || "");
      const sessionId = String(ev.session_id || ev.visitor_id || "");
      const eventName = String(ev.event_name || "");
      const dayKey = toDayKey(ev.created_at);

      if (visitorId) visitorsSet.add(visitorId);
      if (sessionId) sessionsSet.add(sessionId);

      const channel = String(ev.traffic_channel || "direct");
      if (!channelMap.has(channel)) {
        channelMap.set(channel, { visitors: new Set(), events: 0 });
      }
      const chEntry = channelMap.get(channel)!;
      if (visitorId) chEntry.visitors.add(visitorId);
      chEntry.events += 1;

      const dev: "mobile" | "tablet" | "desktop" =
        ev.device_type === "mobile" || ev.device_type === "tablet" ? ev.device_type : "desktop";
      if (visitorId) deviceVisitors[dev].add(visitorId);

      if (dayKey) {
        if (!dailyMap.has(dayKey)) {
          dailyMap.set(dayKey, { visitors: new Set(), pageViews: 0, productViews: 0, addToCart: 0 });
        }
        if (visitorId) dailyMap.get(dayKey)!.visitors.add(visitorId);
      }

      if (eventName === "page_view") {
        pageViews += 1;
        if (dayKey && dailyMap.has(dayKey)) dailyMap.get(dayKey)!.pageViews += 1;

        const path = String(ev.page_path || "/");
        if (!pageStats.has(path)) {
          pageStats.set(path, { views: 0, visitors: new Set() });
        }
        const ps = pageStats.get(path)!;
        ps.views += 1;
        if (visitorId) ps.visitors.add(visitorId);
      } else if (eventName === "view_item") {
        productViews += 1;
        if (visitorId) pdpVisitors.add(visitorId);
        if (dayKey && dailyMap.has(dayKey)) dailyMap.get(dayKey)!.productViews += 1;

        const sku = String(ev.product_sku || ev.product_name || "N/D");
        if (!productStats.has(sku)) {
          productStats.set(sku, {
            sku,
            name: String(ev.product_name || sku),
            brand: String(ev.product_brand || "ORO&CO"),
            views: 0,
            addToCart: 0,
          });
        }
        productStats.get(sku)!.views += 1;

        const brand = String(ev.product_brand || "").trim();
        if (brand) {
          if (!brandStats.has(brand)) brandStats.set(brand, { brand, views: 0, addToCart: 0 });
          brandStats.get(brand)!.views += 1;
        }
      } else if (eventName === "add_to_cart") {
        addToCartCount += 1;
        if (visitorId) cartVisitors.add(visitorId);
        if (dayKey && dailyMap.has(dayKey)) dailyMap.get(dayKey)!.addToCart += 1;

        const sku = String(ev.product_sku || ev.product_name || "N/D");
        if (!productStats.has(sku)) {
          productStats.set(sku, {
            sku,
            name: String(ev.product_name || sku),
            brand: String(ev.product_brand || "ORO&CO"),
            views: 0,
            addToCart: 0,
          });
        }
        productStats.get(sku)!.addToCart += 1;

        const brand = String(ev.product_brand || "").trim();
        if (brand) {
          if (!brandStats.has(brand)) brandStats.set(brand, { brand, views: 0, addToCart: 0 });
          brandStats.get(brand)!.addToCart += 1;
        }
      } else if (eventName === "begin_checkout") {
        checkoutCount += 1;
        if (visitorId) checkoutVisitors.add(visitorId);
      } else if (eventName === "purchase") {
        if (visitorId) buyerVisitors.add(visitorId);
      } else if (eventName === "contact") {
        const method = ev.metadata?.method;
        if (method === "whatsapp") whatsappClicks += 1;
        else if (method === "phone") phoneClicks += 1;
      } else if (eventName === "generate_lead") {
        leadEventsCount += 1;
      }
    }

    // Vendite reali nel periodo (db)
    const sales = salesRes.data || [];
    let totalRevenue = 0;
    let onlineRevenue = 0;
    let storeRevenue = 0;
    let onlineSalesCount = 0;
    let storeSalesCount = 0;

    for (const s of sales) {
      const amount = Number(s.total_amount || 0);
      totalRevenue += amount;
      const isOnline = s.payment_method === "online" || String(s.sale_number || "").startsWith("WEB-");
      if (isOnline) {
        onlineRevenue += amount;
        onlineSalesCount += 1;
      } else {
        storeRevenue += amount;
        storeSalesCount += 1;
      }
    }

    // Carrelli reali abbandonati / da recuperare
    const allCarts = cartsRes.data || [];
    const recoverableCarts = allCarts.filter((c) => c.status !== "converted");
    const recoverableCartsInRange = startIso
      ? recoverableCarts.filter((c) => String(c.last_activity_at || c.created_at) >= startIso)
      : recoverableCarts;

    const abandonedCartsCount = recoverableCarts.length;
    const abandonedCartsValue = recoverableCarts.reduce(
      (sum, c) => sum + Number(c.subtotal || 0),
      0,
    );
    const abandonedCartsItems = recoverableCarts.reduce(
      (sum, c) => sum + Number(c.item_count || 0),
      0,
    );

    const effectiveBuyers = Math.max(buyerVisitors.size, onlineSalesCount);
    const uniqueVisitors = visitorsSet.size;
    const uniqueSessions = sessionsSet.size;

    const pdpRate =
      uniqueVisitors > 0 ? Number(((pdpVisitors.size / uniqueVisitors) * 100).toFixed(1)) : 0;
    const cartRate =
      pdpVisitors.size > 0 ? Number(((cartVisitors.size / pdpVisitors.size) * 100).toFixed(1)) : 0;
    const checkoutRate =
      cartVisitors.size > 0
        ? Number(((checkoutVisitors.size / cartVisitors.size) * 100).toFixed(1))
        : 0;
    const conversionRate =
      uniqueVisitors > 0 ? Number(((effectiveBuyers / uniqueVisitors) * 100).toFixed(2)) : 0;

    let cartAbandonmentRate = 0;
    if (cartVisitors.size > 0) {
      cartAbandonmentRate = Number(
        ((Math.max(0, cartVisitors.size - effectiveBuyers) / cartVisitors.size) * 100).toFixed(1),
      );
    } else if (recoverableCartsInRange.length + onlineSalesCount > 0) {
      cartAbandonmentRate = Number(
        (
          (recoverableCartsInRange.length /
            (recoverableCartsInRange.length + onlineSalesCount)) *
          100
        ).toFixed(1),
      );
    }

    // Serie giornaliera continua sul periodo richiesto
    const seriesDays = Math.min(90, Math.max(1, days));
    const dailySeries: Array<{
      date: string;
      label: string;
      visitors: number;
      pageViews: number;
      productViews: number;
      addToCart: number;
    }> = [];
    const now = new Date();
    for (let i = seriesDays - 1; i >= 0; i -= 1) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const isoDay = d.toISOString().slice(0, 10);
      const entry = dailyMap.get(isoDay);
      dailySeries.push({
        date: isoDay,
        label: `${d.getUTCDate().toString().padStart(2, "0")}/${(d.getUTCMonth() + 1)
          .toString()
          .padStart(2, "0")}`,
        visitors: entry ? entry.visitors.size : 0,
        pageViews: entry ? entry.pageViews : 0,
        productViews: entry ? entry.productViews : 0,
        addToCart: entry ? entry.addToCart : 0,
      });
    }

    const totalChannelVisitors = Array.from(channelMap.values()).reduce(
      (sum, c) => sum + c.visitors.size,
      0,
    );
    const channels = Array.from(channelMap.entries())
      .map(([key, val]) => ({
        key,
        label: CHANNEL_LABELS[key] || key,
        visitors: val.visitors.size,
        events: val.events,
        percentage:
          totalChannelVisitors > 0
            ? Number(((val.visitors.size / totalChannelVisitors) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => b.visitors - a.visitors || b.events - a.events);

    const totalDevVisitors =
      deviceVisitors.mobile.size + deviceVisitors.desktop.size + deviceVisitors.tablet.size;
    const devices = [
      {
        key: "mobile",
        label: "Smartphone",
        visitors: deviceVisitors.mobile.size,
        percentage:
          totalDevVisitors > 0
            ? Number(((deviceVisitors.mobile.size / totalDevVisitors) * 100).toFixed(1))
            : 0,
      },
      {
        key: "desktop",
        label: "Computer / Desktop",
        visitors: deviceVisitors.desktop.size,
        percentage:
          totalDevVisitors > 0
            ? Number(((deviceVisitors.desktop.size / totalDevVisitors) * 100).toFixed(1))
            : 0,
      },
      {
        key: "tablet",
        label: "Tablet",
        visitors: deviceVisitors.tablet.size,
        percentage:
          totalDevVisitors > 0
            ? Number(((deviceVisitors.tablet.size / totalDevVisitors) * 100).toFixed(1))
            : 0,
      },
    ];

    const topPages = Array.from(pageStats.entries())
      .map(([path, s]) => ({
        path,
        views: s.views,
        uniqueVisitors: s.visitors.size,
      }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);

    const topProducts = Array.from(productStats.values())
      .sort((a, b) => b.addToCart * 3 + b.views - (a.addToCart * 3 + a.views))
      .slice(0, 10);

    const topBrands = Array.from(brandStats.values())
      .sort((a, b) => b.views + b.addToCart * 3 - (a.views + a.addToCart * 3))
      .slice(0, 10);

    const consents = consentsRes.data || [];
    const totalConsents = consents.length;
    const consentVisitorsSet = new Set<string>();
    const consentDayMap = new Map<string, { visitors: Set<string>; analyticsAccepted: number }>();

    for (const c of consents) {
      const vid = String(c.visitor_id || "");
      const dayKey = toDayKey(c.created_at);
      if (vid) consentVisitorsSet.add(vid);
      if (dayKey) {
        if (!consentDayMap.has(dayKey)) {
          consentDayMap.set(dayKey, { visitors: new Set(), analyticsAccepted: 0 });
        }
        const entry = consentDayMap.get(dayKey)!;
        if (vid) entry.visitors.add(vid);
        if (c.categories?.analytics) entry.analyticsAccepted += 1;
      }
    }

    const consentsByDay = Array.from(consentDayMap.entries())
      .map(([date, val]) => {
        const [, mm, dd] = date.split("-");
        return {
          date,
          label: `${dd}/${mm}`,
          uniqueVisitors: val.visitors.size,
          analyticsAccepted: val.analyticsAccepted,
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const analyticsAccepted = consents.filter((c) => Boolean(c.categories?.analytics)).length;
    const marketingAccepted = consents.filter((c) => Boolean(c.categories?.marketing)).length;

    const mappedCarts = recoverableCarts.slice(0, 20).map((cart) => ({
      id: String(cart.id),
      visitorId: String(cart.visitor_id || ""),
      email: cart.email ? String(cart.email) : null,
      phone: cart.phone ? String(cart.phone) : null,
      subtotal: Number(cart.subtotal || 0),
      itemCount: Number(cart.item_count || 0),
      status: String(cart.status || "active"),
      syncedToN8n: Boolean(cart.synced_to_n8n),
      lastActivityAt: String(cart.last_activity_at || cart.created_at),
      items: (Array.isArray(cart.items) ? cart.items : []).map((it: any) => ({
        name: String(it?.product?.name || it?.name || "Articolo"),
        brand: String(it?.product?.brand || it?.brand || ""),
        sku: String(it?.product?.sku || it?.sku || ""),
        price: Number(it?.product?.price ?? it?.price ?? 0),
        quantity: Number(it?.quantity || 1),
        variantLabel: it?.variantLabel ? String(it.variantLabel) : undefined,
      })),
    }));

    return NextResponse.json(
      {
        success: true,
        range: rangeKey,
        summary: {
          uniqueVisitors,
          uniqueSessions,
          pageViews,
          pagesPerSession:
            uniqueSessions > 0 ? Number((pageViews / uniqueSessions).toFixed(1)) : 0,
          productViews,
          addToCartCount,
          checkoutCount,
          onlinePurchases: onlineSalesCount,
          storeSalesCount,
          totalRevenue: Number(totalRevenue.toFixed(2)),
          onlineRevenue: Number(onlineRevenue.toFixed(2)),
          storeRevenue: Number(storeRevenue.toFixed(2)),
          aov:
            sales.length > 0 ? Number((totalRevenue / sales.length).toFixed(2)) : 0,
          whatsappClicks,
          phoneClicks,
          appointmentsCount: Math.max(appointmentsRes.count || 0, leadEventsCount),
          abandonedCartsCount,
          abandonedCartsInRangeCount: recoverableCartsInRange.length,
          abandonedCartsValue: Number(abandonedCartsValue.toFixed(2)),
          abandonedCartsItems,
          cartAbandonmentRate,
          conversionRate,
          totalConsents,
          consentUniqueVisitors: consentVisitorsSet.size,
          analyticsConsentRate:
            totalConsents > 0 ? Number(((analyticsAccepted / totalConsents) * 100).toFixed(1)) : 0,
          marketingConsentRate:
            totalConsents > 0 ? Number(((marketingAccepted / totalConsents) * 100).toFixed(1)) : 0,
        },
        funnel: {
          visitors: uniqueVisitors,
          productVisitors: pdpVisitors.size,
          cartVisitors: cartVisitors.size,
          checkoutVisitors: checkoutVisitors.size,
          buyers: effectiveBuyers,
          pdpRate,
          cartRate,
          checkoutRate,
        },
        dailySeries,
        channels,
        devices,
        topPages,
        topProducts,
        topBrands,
        consentsByDay,
        abandonedCarts: mappedCarts,
        trackingStatus: {
          firstPartyEnabled: true,
          ga4Configured: Boolean((process.env.NEXT_PUBLIC_GA4_ID || "").trim()),
          gtmConfigured: Boolean((process.env.NEXT_PUBLIC_GTM_ID || "").trim()),
          metaCapiConfigured: Boolean(
            (process.env.META_PIXEL_ID || "").trim() && (process.env.META_CAPI_TOKEN || "").trim(),
          ),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[API Admin Analytics GET] Error:", err);
    return NextResponse.json(
      { success: false, error: "Impossibile caricare le statistiche" },
      { status: 500 },
    );
  }
}
