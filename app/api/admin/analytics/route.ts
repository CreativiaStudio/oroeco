import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { COLD_ARCHIVE_RETENTION_DAYS, RAW_ANALYTICS_RETENTION_DAYS } from "@/lib/coldArchive";
import { getServiceSupabase } from "@/lib/supabase";
import { fetchAllPaged } from "@/lib/supabasePagination";

export const dynamic = "force-dynamic";

type RangeKey = "today" | "7d" | "30d" | "90d" | "all";

const ANALYTICS_CACHE_TTL_MS = 60_000;
const analyticsMemoryCache = new Map<RangeKey, { expiresAt: number; payload: unknown }>();

const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  google_organic: "Google Organico",
  google_paid: "Google Ads",
  instagram_organic: "Instagram (Organico / Social)",
  instagram_paid: "Instagram Ads",
  facebook_organic: "Facebook (Organico / Social)",
  facebook_paid: "Facebook Ads",
  direct: "Accesso Diretto",
  referral: "Link Esterni / Referral",
  email: "Email / Newsletter",
  other: "Altri Canali",
};

function resolveStartDate(range: string | null): { key: RangeKey; startIso: string | null; days: number } {
  const now = new Date();
  switch (range) {
    case "today": {
      const start = new Date(now);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "today", startIso: start.toISOString(), days: 1 };
    }
    case "90d": {
      const start = new Date(now.getTime() - 89 * 24 * 60 * 60 * 1000);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "90d", startIso: start.toISOString(), days: 90 };
    }
    case "all":
      return { key: "all", startIso: null, days: 30 };
    case "30d":
    case "launch": {
      const start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "30d", startIso: start.toISOString(), days: 30 };
    }
    case "7d":
    default: {
      const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      start.setUTCHours(0, 0, 0, 0);
      return { key: "7d", startIso: start.toISOString(), days: 7 };
    }
  }
}

function nextUtcDayIso(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

function toDayKey(iso: string): string {
  return String(iso || "").slice(0, 10);
}

function normalizeGa4SourceChannel(sourceMedium: string): { key: string; label: string } {
  const sm = sourceMedium.toLowerCase();
  if (sm.includes("(direct)")) return { key: "direct", label: CHANNEL_LABELS.direct };
  if (sm.includes("instagram")) {
    return sm.includes("cpc") || sm.includes("paid")
      ? { key: "instagram_paid", label: CHANNEL_LABELS.instagram_paid }
      : { key: "instagram_organic", label: CHANNEL_LABELS.instagram_organic };
  }
  if (sm.includes("facebook") || sm.includes("fb.com")) {
    return sm.includes("cpc") || sm.includes("paid")
      ? { key: "facebook_paid", label: CHANNEL_LABELS.facebook_paid }
      : { key: "facebook_organic", label: CHANNEL_LABELS.facebook_organic };
  }
  if (sm.includes("google") && sm.includes("organic")) {
    return { key: "google_organic", label: CHANNEL_LABELS.google_organic };
  }
  if (sm.includes("google") && (sm.includes("cpc") || sm.includes("paid"))) {
    return { key: "google_paid", label: CHANNEL_LABELS.google_paid };
  }
  if (sm.includes("not set")) {
    return { key: "other", label: "Origine Non Rilevata (Privacy)" };
  }
  if (sm.includes("referral")) {
    return { key: "referral", label: CHANNEL_LABELS.referral };
  }
  return { key: "other", label: CHANNEL_LABELS.other };
}

function humanizeProductSlug(slugPath: string): string {
  const slug = slugPath.replace(/^\/prodotto\//, "").replace(/-[a-z0-9]{1,8}$/i, (m) => m.toUpperCase());
  return slug
    .split("-")
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ""))
    .join(" ")
    .slice(0, 90);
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
    const bypassCache = searchParams.get("fresh") === "1";

    if (!bypassCache) {
      const cached = analyticsMemoryCache.get(rangeKey);
      if (cached && cached.expiresAt > Date.now()) {
        return NextResponse.json(cached.payload, {
          headers: { "Cache-Control": "private, max-age=30" },
        });
      }
    }

    const startDateOnly = startIso ? startIso.slice(0, 10) : null;
    const sb = getServiceSupabase();

    const [ga4Rows, rollupAllRows, cartsRes, sales, consents, appointmentsRes, coldArchivesRes] =
      await Promise.all([
        fetchAllPaged<any>(
          (from, to) => {
            let q = sb
              .from("oroeco_ga4_snapshots")
              .select("*")
              .order("snapshot_date", { ascending: true })
              .range(from, to);
            if (startDateOnly) q = q.gte("snapshot_date", startDateOnly);
            return q;
          },
          { label: "Analytics ga4_snapshots" },
        ),
        fetchAllPaged<any>(
          (from, to) => {
            let q = sb
              .from("oroeco_analytics_daily_rollup")
              .select("*")
              .order("rollup_date", { ascending: true })
              .range(from, to);
            if (startDateOnly) q = q.gte("rollup_date", startDateOnly);
            return q;
          },
          { label: "Analytics daily_rollup" },
        ),
        sb
          .from("oroeco_abandoned_carts")
          .select(
            "id,visitor_id,email,phone,items,item_count,subtotal,status,synced_to_n8n,last_activity_at,created_at",
          )
          .not("visitor_id", "like", "vid_test_%")
          .order("last_activity_at", { ascending: false })
          .limit(150),
        fetchAllPaged<any>(
          (from, to) => {
            let q = sb
              .from("oroeco_sales")
              .select("id,sale_number,sale_type,payment_method,total_amount,status,created_at")
              .eq("status", "completed")
              .order("created_at", { ascending: false })
              .range(from, to);
            if (startIso) q = q.gte("created_at", startIso);
            return q;
          },
          { label: "Analytics sales" },
        ),
        fetchAllPaged<any>(
          (from, to) => {
            let q = sb
              .from("oroeco_cookie_consents")
              .select("visitor_id,categories,created_at")
              .order("created_at", { ascending: false })
              .range(from, to);
            if (startIso) q = q.gte("created_at", startIso);
            return q;
          },
          { label: "Analytics consents" },
        ),
        (() => {
          let q = sb
            .from("oroeco_audit_log")
            .select("id", { count: "exact", head: true })
            .eq("category", "CRM")
            .eq("action", "APPOINTMENT_BOOKED");
          if (startIso) q = q.gte("created_at", startIso);
          return q;
        })(),
        sb
          .from("oroeco_cold_archives")
          .select("dataset,period_key,summary,pruned_at")
          .in("dataset", ["analytics_monthly", "cookie_consents", "abandoned_carts"])
          .order("period_key", { ascending: true }),
      ]);

    const ga4ByDate = new Map<string, any>();
    let latestGa4SyncedAt: string | null = null;
    let latestGa4Date: string | null = null;
    let latestGa4Breakdown: any = null;

    for (const row of ga4Rows) {
      const dk = String(row.snapshot_date || "").slice(0, 10);
      if (dk) {
        ga4ByDate.set(dk, row);
        if (!latestGa4Date || dk > latestGa4Date) latestGa4Date = dk;
      }
      if (row.synced_at && (!latestGa4SyncedAt || String(row.synced_at) > latestGa4SyncedAt)) {
        latestGa4SyncedAt = String(row.synced_at);
      }
      if (row.breakdown && typeof row.breakdown === "object" && Object.keys(row.breakdown).length > 0) {
        latestGa4Breakdown = row.breakdown;
      }
    }

    // Rollup giornalieri compatti per giorni non già coperti dagli snapshot GA4
    const rollupRows = rollupAllRows.filter((r: any) => {
      const dk = String(r.rollup_date || "").slice(0, 10);
      return dk && !ga4ByDate.has(dk);
    });
    const rollupByDate = new Map<string, any>();
    let latestRollupDate: string | null = null;
    for (const r of rollupRows) {
      const dk = String(r.rollup_date || "").slice(0, 10);
      if (!dk) continue;
      rollupByDate.set(dk, r);
      if (!latestRollupDate || dk > latestRollupDate) latestRollupDate = dk;
    }

    // Limite minimo eventi grezzi: non scaricare MAI giorni già consolidati nei rollup (taglio egress)
    const rawFloorCandidates: string[] = [];
    if (startIso) rawFloorCandidates.push(startIso);
    if (latestGa4SyncedAt) rawFloorCandidates.push(latestGa4SyncedAt);
    if (latestRollupDate) {
      rawFloorCandidates.push(nextUtcDayIso(latestRollupDate));
    }
    const effectiveRawStartIso = rawFloorCandidates.length
      ? rawFloorCandidates.reduce((max, cur) => (cur > max ? cur : max))
      : null;

    const [events, contactEvents] = await Promise.all([
      fetchAllPaged<any>(
        (from, to) => {
          let q = sb
            .from("oroeco_analytics_events")
            .select(
              "event_name,visitor_id,session_id,page_path,traffic_channel,device_type,product_sku,product_name,product_brand,event_value,created_at",
            )
            .order("created_at", { ascending: false })
            .range(from, to);
          if (effectiveRawStartIso) q = q.gte("created_at", effectiveRawStartIso);
          return q;
        },
        { label: "Analytics raw events" },
      ),
      fetchAllPaged<any>(
        (from, to) => {
          let q = sb
            .from("oroeco_analytics_events")
            .select("metadata,created_at")
            .eq("event_name", "contact")
            .order("created_at", { ascending: false })
            .range(from, to);
          if (effectiveRawStartIso) q = q.gte("created_at", effectiveRawStartIso);
          return q;
        },
        { label: "Analytics contact clicks" },
      ),
    ]);

    // Eventi live raccolti DOPO l'ultima sincronizzazione GA4 e non già consolidati nei rollup
    const postSyncEvents = events.filter((ev) => {
      const createdAt = String(ev.created_at || "");
      if (latestGa4SyncedAt && createdAt <= latestGa4SyncedAt) return false;
      const dk = toDayKey(createdAt);
      if (dk && rollupByDate.has(dk)) return false;
      return true;
    });

    const liveVisitors = new Set<string>();
    const liveSessions = new Set<string>();
    const pdpVisitors = new Set<string>();
    const cartVisitors = new Set<string>();
    const checkoutVisitors = new Set<string>();
    const buyerVisitors = new Set<string>();

    let livePageViews = 0;
    let liveProductViews = 0;
    let liveAddToCart = 0;
    let liveCheckoutCount = 0;
    let whatsappClicks = 0;
    let phoneClicks = 0;
    let leadEventsCount = 0;

    const dailyLiveMap = new Map<
      string,
      { visitors: Set<string>; sessions: Set<string>; pageViews: number; productViews: number; addToCart: number }
    >();
    const postChannelMap = new Map<string, { visitors: Set<string>; sessions: Set<string>; events: number }>();
    const postDeviceMap = {
      mobile: { visitors: new Set<string>(), views: 0 },
      desktop: { visitors: new Set<string>(), views: 0 },
      tablet: { visitors: new Set<string>(), views: 0 },
    };
    const postPageStats = new Map<string, { views: number; visitors: Set<string> }>();
    const productStats = new Map<string, { sku: string; name: string; brand: string; views: number; addToCart: number }>();
    const brandStats = new Map<string, { brand: string; views: number; addToCart: number }>();

    // Aggrega prima i giorni storici consolidati nei rollup (1 riga compatta per giorno)
    let rollupVisitorsSum = 0;
    let rollupSessionsSum = 0;
    let rollupPageViewsSum = 0;
    let rollupProductViewsSum = 0;
    let rollupPdpVisitorsSum = 0;
    let rollupAddToCartSum = 0;
    let rollupCartVisitorsSum = 0;
    let rollupCheckoutCountSum = 0;
    let rollupCheckoutVisitorsSum = 0;
    let rollupBuyerVisitorsSum = 0;
    const rollupChannelTotals = new Map<string, { visitors: number; sessions: number }>();
    const rollupDevicesTotals = { mobile: 0, desktop: 0, tablet: 0 };
    const rollupPageTotals = new Map<string, { views: number; uniqueVisitors: number }>();

    for (const r of rollupRows) {
      rollupVisitorsSum += Number(r.unique_visitors || 0);
      rollupSessionsSum += Number(r.unique_sessions || 0);
      rollupPageViewsSum += Number(r.page_views || 0);
      rollupProductViewsSum += Number(r.product_views || 0);
      rollupPdpVisitorsSum += Number(r.pdp_visitors || 0);
      rollupAddToCartSum += Number(r.add_to_cart || 0);
      rollupCartVisitorsSum += Number(r.cart_visitors || 0);
      rollupCheckoutCountSum += Number(r.begin_checkout || 0);
      rollupCheckoutVisitorsSum += Number(r.checkout_visitors || 0);
      rollupBuyerVisitorsSum += Number(r.buyer_visitors || 0);
      whatsappClicks += Number(r.whatsapp_clicks || 0);
      phoneClicks += Number(r.phone_clicks || 0);
      leadEventsCount += Number(r.leads_count || 0);

      if (Array.isArray(r.channels)) {
        for (const c of r.channels) {
          const chKey = String(c?.key || "direct");
          const prev = rollupChannelTotals.get(chKey) || { visitors: 0, sessions: 0 };
          prev.visitors += Number(c?.visitors || 0);
          prev.sessions += Number(c?.sessions ?? c?.events ?? 0);
          rollupChannelTotals.set(chKey, prev);
        }
      }
      if (r.devices && typeof r.devices === "object") {
        rollupDevicesTotals.desktop += Number(r.devices.desktop?.visitors || 0);
        rollupDevicesTotals.mobile += Number(r.devices.mobile?.visitors || 0);
        rollupDevicesTotals.tablet += Number(r.devices.tablet?.visitors || 0);
      }
      if (Array.isArray(r.top_pages)) {
        for (const pg of r.top_pages) {
          const p = String(pg?.path || "/");
          const prev = rollupPageTotals.get(p) || { views: 0, uniqueVisitors: 0 };
          prev.views += Number(pg?.views || 0);
          prev.uniqueVisitors += Number(pg?.uniqueVisitors || 0);
          rollupPageTotals.set(p, prev);
        }
      }
      if (Array.isArray(r.top_products)) {
        for (const pr of r.top_products) {
          const sku = String(pr?.sku || pr?.name || "N/D");
          const prev = productStats.get(sku) || {
            sku,
            name: String(pr?.name || sku),
            brand: String(pr?.brand || "ORO&CO"),
            views: 0,
            addToCart: 0,
          };
          prev.views += Number(pr?.views || 0);
          prev.addToCart += Number(pr?.addToCart || 0);
          productStats.set(sku, prev);
        }
      }
      if (Array.isArray(r.top_brands)) {
        for (const br of r.top_brands) {
          const brand = String(br?.brand || "").trim();
          if (!brand) continue;
          const prev = brandStats.get(brand) || { brand, views: 0, addToCart: 0 };
          prev.views += Number(br?.views || 0);
          prev.addToCart += Number(br?.addToCart || 0);
          brandStats.set(brand, prev);
        }
      }
    }

    // Mesi freddi (> 90 giorni) cristallizzati su Cloudflare R2: fondi SOLO mesi non già presenti in DB caldo
    const coldArchives = coldArchivesRes.data || [];
    const hotAnalyticsMonths = new Set<string>([
      ...Array.from(ga4ByDate.keys()).map((d) => d.slice(0, 7)),
      ...Array.from(rollupByDate.keys()).map((d) => d.slice(0, 7)),
    ]);
    const hotConsentMonths = new Set<string>(
      consents.map((c) => toDayKey(c.created_at).slice(0, 7)).filter(Boolean),
    );
    const hotCartMonths = new Set<string>(
      (cartsRes.data || [])
        .map((c: any) => toDayKey(String(c.last_activity_at || c.created_at || "")).slice(0, 7))
        .filter(Boolean),
    );
    const startMonthKey = startDateOnly ? startDateOnly.slice(0, 7) : null;

    let coldConsentsCount = 0;
    let coldConsentUniqueVisitorsCount = 0;
    let coldAnalyticsAccepted = 0;
    let coldMarketingAccepted = 0;
    const coldConsentDays: Array<{ date: string; total: number; analytics: number }> = [];
    const coldDailySeriesMap = new Map<
      string,
      { visitors: number; sessions: number; pageViews: number; productViews: number; addToCart: number }
    >();
    let coldCartsCount = 0;
    let coldCartsValue = 0;
    let coldCartsItems = 0;

    for (const arch of coldArchives) {
      const pk = String(arch.period_key || "");
      if (startMonthKey && pk < startMonthKey) continue;
      const sum = (arch.summary || {}) as Record<string, any>;

      if (arch.dataset === "analytics_monthly" && arch.pruned_at && !hotAnalyticsMonths.has(pk)) {
        rollupVisitorsSum += Number(sum.visitors || 0);
        rollupSessionsSum += Number(sum.sessions || 0);
        rollupPageViewsSum += Number(sum.pageViews || 0);
        rollupProductViewsSum += Number(sum.productViews || 0);
        rollupPdpVisitorsSum += Number(sum.pdpVisitors || 0);
        rollupAddToCartSum += Number(sum.addToCart || 0);
        rollupCartVisitorsSum += Number(sum.cartVisitors || 0);
        rollupCheckoutCountSum += Number(sum.checkoutCount || 0);
        rollupCheckoutVisitorsSum += Number(sum.checkoutVisitors || 0);
        rollupBuyerVisitorsSum += Number(sum.buyerVisitors || 0);
        whatsappClicks += Number(sum.whatsappClicks || 0);
        phoneClicks += Number(sum.phoneClicks || 0);
        leadEventsCount += Number(sum.leadsCount || 0);

        if (Array.isArray(sum.channels)) {
          for (const c of sum.channels) {
            const chKey = String(c?.key || "direct");
            const prev = rollupChannelTotals.get(chKey) || { visitors: 0, sessions: 0 };
            prev.visitors += Number(c?.visitors || 0);
            prev.sessions += Number(c?.sessions || 0);
            rollupChannelTotals.set(chKey, prev);
          }
        }
        if (sum.devices && typeof sum.devices === "object") {
          rollupDevicesTotals.desktop += Number(sum.devices.desktop || 0);
          rollupDevicesTotals.mobile += Number(sum.devices.mobile || 0);
          rollupDevicesTotals.tablet += Number(sum.devices.tablet || 0);
        }
        if (Array.isArray(sum.topPages)) {
          for (const pg of sum.topPages) {
            const p = String(pg?.path || "/");
            const prev = rollupPageTotals.get(p) || { views: 0, uniqueVisitors: 0 };
            prev.views += Number(pg?.views || 0);
            prev.uniqueVisitors += Number(pg?.uniqueVisitors || 0);
            rollupPageTotals.set(p, prev);
          }
        }
        if (Array.isArray(sum.topProducts)) {
          for (const pr of sum.topProducts) {
            const sku = String(pr?.sku || pr?.name || "N/D");
            const prev = productStats.get(sku) || {
              sku,
              name: String(pr?.name || sku),
              brand: String(pr?.brand || "ORO&CO"),
              views: 0,
              addToCart: 0,
            };
            prev.views += Number(pr?.views || 0);
            prev.addToCart += Number(pr?.addToCart || 0);
            productStats.set(sku, prev);
          }
        }
        if (Array.isArray(sum.topBrands)) {
          for (const br of sum.topBrands) {
            const brand = String(br?.brand || "").trim();
            if (!brand) continue;
            const prev = brandStats.get(brand) || { brand, views: 0, addToCart: 0 };
            prev.views += Number(br?.views || 0);
            prev.addToCart += Number(br?.addToCart || 0);
            brandStats.set(brand, prev);
          }
        }
        if (Array.isArray(sum.dailySeries)) {
          for (const ds of sum.dailySeries) {
            if (!ds?.date) continue;
            coldDailySeriesMap.set(String(ds.date), {
              visitors: Number(ds.visitors || 0),
              sessions: Number(ds.sessions || 0),
              pageViews: Number(ds.pageViews || 0),
              productViews: Number(ds.productViews || 0),
              addToCart: Number(ds.addToCart || 0),
            });
          }
        }
      } else if (arch.dataset === "abandoned_carts" && arch.pruned_at && !hotCartMonths.has(pk)) {
        coldCartsCount += Number(sum.recoverableCount || 0);
        coldCartsValue += Number(sum.recoverableValue || 0);
        coldCartsItems += Number(sum.recoverableItems || 0);
      } else if (arch.dataset === "cookie_consents" && arch.pruned_at && !hotConsentMonths.has(pk)) {
        coldConsentsCount += Number(sum.totalConsents || 0);
        coldConsentUniqueVisitorsCount += Number(sum.uniqueVisitorsCount || 0);
        coldAnalyticsAccepted += Number(sum.analyticsAccepted || 0);
        coldMarketingAccepted += Number(sum.marketingAccepted || 0);
        if (Array.isArray(sum.byDay)) {
          for (const d of sum.byDay) {
            if (d?.date) {
              coldConsentDays.push({
                date: String(d.date),
                total: Number(d.total || 0),
                analytics: Number(d.analytics || 0),
              });
            }
          }
        }
      }
    }

    for (const ce of contactEvents) {
      const createdAt = String(ce.created_at || "");
      if (latestGa4SyncedAt && createdAt <= latestGa4SyncedAt) continue;
      const dk = toDayKey(createdAt);
      if (dk && rollupByDate.has(dk)) continue;
      const method = ce.metadata?.method;
      if (method === "whatsapp") whatsappClicks += 1;
      else if (method === "phone") phoneClicks += 1;
    }

    for (const ev of postSyncEvents) {
      const visitorId = String(ev.visitor_id || "");
      const sessionId = String(ev.session_id || ev.visitor_id || "");
      const eventName = String(ev.event_name || "");
      const dayKey = toDayKey(ev.created_at);

      if (visitorId) liveVisitors.add(visitorId);
      if (sessionId) liveSessions.add(sessionId);

      const channel = String(ev.traffic_channel || "direct");
      if (!postChannelMap.has(channel)) {
        postChannelMap.set(channel, { visitors: new Set(), sessions: new Set(), events: 0 });
      }
      const ch = postChannelMap.get(channel)!;
      if (visitorId) ch.visitors.add(visitorId);
      if (sessionId) ch.sessions.add(sessionId);
      ch.events += 1;

      const dev: "mobile" | "tablet" | "desktop" =
        ev.device_type === "mobile" || ev.device_type === "tablet" ? ev.device_type : "desktop";
      if (visitorId) postDeviceMap[dev].visitors.add(visitorId);

      if (dayKey) {
        if (!dailyLiveMap.has(dayKey)) {
          dailyLiveMap.set(dayKey, {
            visitors: new Set(),
            sessions: new Set(),
            pageViews: 0,
            productViews: 0,
            addToCart: 0,
          });
        }
        const dl = dailyLiveMap.get(dayKey)!;
        if (visitorId) dl.visitors.add(visitorId);
        if (sessionId) dl.sessions.add(sessionId);
      }

      if (eventName === "page_view") {
        livePageViews += 1;
        postDeviceMap[dev].views += 1;
        if (dayKey && dailyLiveMap.has(dayKey)) dailyLiveMap.get(dayKey)!.pageViews += 1;

        const path = String(ev.page_path || "/");
        if (!postPageStats.has(path)) postPageStats.set(path, { views: 0, visitors: new Set() });
        const ps = postPageStats.get(path)!;
        ps.views += 1;
        if (visitorId) ps.visitors.add(visitorId);
      } else if (eventName === "view_item") {
        liveProductViews += 1;
        if (visitorId) pdpVisitors.add(visitorId);
        if (dayKey && dailyLiveMap.has(dayKey)) dailyLiveMap.get(dayKey)!.productViews += 1;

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
        liveAddToCart += 1;
        if (visitorId) cartVisitors.add(visitorId);
        if (dayKey && dailyLiveMap.has(dayKey)) dailyLiveMap.get(dayKey)!.addToCart += 1;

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
        liveCheckoutCount += 1;
        if (visitorId) checkoutVisitors.add(visitorId);
      } else if (eventName === "purchase") {
        if (visitorId) buyerVisitors.add(visitorId);
      } else if (eventName === "generate_lead") {
        leadEventsCount += 1;
      }
    }

    // Consensi GDPR (caldi + mesi potati su R2)
    const totalConsents = consents.length + coldConsentsCount;
    const consentVisitorsSet = new Set<string>();
    const consentDayMap = new Map<string, { visitors: Set<string>; extraCount: number; analyticsAccepted: number }>();

    for (const cd of coldConsentDays) {
      consentDayMap.set(cd.date, {
        visitors: new Set(),
        extraCount: cd.total,
        analyticsAccepted: cd.analytics,
      });
    }

    for (const c of consents) {
      const vid = String(c.visitor_id || "");
      const dayKey = toDayKey(c.created_at);
      if (vid) consentVisitorsSet.add(vid);
      if (dayKey) {
        if (!consentDayMap.has(dayKey)) {
          consentDayMap.set(dayKey, { visitors: new Set(), extraCount: 0, analyticsAccepted: 0 });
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
          uniqueVisitors: val.visitors.size + val.extraCount,
          analyticsAccepted: val.analyticsAccepted,
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const analyticsAccepted =
      consents.filter((c) => Boolean(c.categories?.analytics)).length + coldAnalyticsAccepted;
    const marketingAccepted =
      consents.filter((c) => Boolean(c.categories?.marketing)).length + coldMarketingAccepted;

    // Serie giornaliera continua (R2 archivi >90gg + GA4 storico + rollup compatti + live events)
    let seriesDays = Math.min(90, Math.max(1, days));
    if (rangeKey === "all") {
      const oldestCandidates = [
        ...Array.from(coldDailySeriesMap.keys()),
        ...Array.from(ga4ByDate.keys()),
        ...Array.from(rollupByDate.keys()),
        ...Array.from(dailyLiveMap.keys()),
      ].sort();
      if (oldestCandidates.length > 0) {
        const diff =
          Math.ceil(
            (Date.now() - new Date(`${oldestCandidates[0]}T00:00:00.000Z`).getTime()) /
              (24 * 60 * 60 * 1000),
          ) + 1;
        seriesDays = Math.min(3650, Math.max(1, diff));
      }
    }
    const dailySeries: Array<{
      date: string;
      label: string;
      visitors: number;
      sessions: number;
      pageViews: number;
      productViews: number;
      addToCart: number;
    }> = [];
    const now = new Date();
    for (let i = seriesDays - 1; i >= 0; i -= 1) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const isoDay = d.toISOString().slice(0, 10);
      const ga4 = ga4ByDate.get(isoDay);
      const rollup = rollupByDate.get(isoDay);
      const liveDay = dailyLiveMap.get(isoDay);
      const consentDay = consentDayMap.get(isoDay);
      const coldDay = coldDailySeriesMap.get(isoDay);

      if (!ga4 && !rollup && !liveDay && !consentDay && !coldDay && seriesDays > 90) {
        continue;
      }

      const baseVisitors = ga4
        ? (ga4.active_users || 0)
        : rollup
          ? Number(rollup.unique_visitors || 0)
          : coldDay
            ? coldDay.visitors
            : 0;
      const visitors = Math.max(
        baseVisitors + (liveDay ? liveDay.visitors.size : 0),
        consentDay ? consentDay.visitors.size : 0,
      );
      const sessionsCount =
        (ga4 ? (ga4.sessions || 0) : rollup ? Number(rollup.unique_sessions || 0) : coldDay ? coldDay.sessions : 0) +
        (liveDay ? liveDay.sessions.size : 0);
      const pageViewsCount =
        (ga4 ? (ga4.screen_page_views || 0) : rollup ? Number(rollup.page_views || 0) : coldDay ? coldDay.pageViews : 0) +
        (liveDay ? liveDay.pageViews : 0);
      const productViewsCount =
        (ga4 ? (ga4.view_item_count || 0) : rollup ? Number(rollup.product_views || 0) : coldDay ? coldDay.productViews : 0) +
        (liveDay ? liveDay.productViews : 0);
      const addToCartCountDay =
        (ga4 ? (ga4.add_to_cart_count || 0) : rollup ? Number(rollup.add_to_cart || 0) : coldDay ? coldDay.addToCart : 0) +
        (liveDay ? liveDay.addToCart : 0);

      dailySeries.push({
        date: isoDay,
        label: `${d.getUTCDate().toString().padStart(2, "0")}/${(d.getUTCMonth() + 1)
          .toString()
          .padStart(2, "0")}`,
        visitors,
        sessions: sessionsCount,
        pageViews: pageViewsCount,
        productViews: productViewsCount,
        addToCart: addToCartCountDay,
      });
    }

    // Totali aggregati GA4 + rollup compatti + live post-sync
    const ga4FirstVisitsSum = ga4Rows.reduce((s, r) => s + Number(r.first_visit_count || 0), 0);
    const ga4UsersDailySum = ga4Rows.reduce((s, r) => s + Number(r.active_users || 0), 0);
    const ga4SessionsSum = ga4Rows.reduce((s, r) => s + Number(r.sessions || 0), 0);
    const ga4PageViewsSum = ga4Rows.reduce((s, r) => s + Number(r.screen_page_views || 0), 0);
    const ga4ViewItemSum = ga4Rows.reduce((s, r) => s + Number(r.view_item_count || 0), 0);
    const ga4AddToCartSum = ga4Rows.reduce((s, r) => s + Number(r.add_to_cart_count || 0), 0);
    const ga4CheckoutSum = ga4Rows.reduce((s, r) => s + Number(r.begin_checkout_count || 0), 0);
    const ga4ScrollSum = ga4Rows.reduce((s, r) => s + Number(r.scroll_count || 0), 0);
    const ga4FormStartSum = ga4Rows.reduce((s, r) => s + Number(r.form_start_count || 0), 0);

    const uniqueVisitors =
      rangeKey === "today"
        ? Math.max(ga4UsersDailySum + rollupVisitorsSum + liveVisitors.size, consentVisitorsSet.size)
        : Math.max(
            ga4FirstVisitsSum + rollupVisitorsSum + liveVisitors.size,
            ga4UsersDailySum > 0 ? ga4FirstVisitsSum + rollupVisitorsSum + liveVisitors.size : 0,
            consentVisitorsSet.size,
          );

    const uniqueSessions = ga4SessionsSum + rollupSessionsSum + liveSessions.size;
    const pageViews = ga4PageViewsSum + rollupPageViewsSum + livePageViews;
    const productViews = ga4ViewItemSum + rollupProductViewsSum + liveProductViews;
    const addToCartCount = ga4AddToCartSum + rollupAddToCartSum + liveAddToCart;
    const checkoutCount = ga4CheckoutSum + rollupCheckoutCountSum + liveCheckoutCount;

    // Canali (GA4 breakdown nel periodo multi-giorno + rollup + post-sync live)
    const mergedChannels = new Map<string, { label: string; visitors: number; sessions: number }>();
    const includeBreakdown = rangeKey !== "today" && latestGa4Breakdown;

    if (includeBreakdown && Array.isArray(latestGa4Breakdown.sources)) {
      for (const s of latestGa4Breakdown.sources) {
        const mapped = normalizeGa4SourceChannel(String(s.sourceMedium || ""));
        const prev = mergedChannels.get(mapped.key) || { label: mapped.label, visitors: 0, sessions: 0 };
        prev.visitors += Number(s.users || 0);
        prev.sessions += Number(s.sessions || 0);
        mergedChannels.set(mapped.key, prev);
      }
    }
    for (const [key, val] of rollupChannelTotals.entries()) {
      const label = CHANNEL_LABELS[key] || key;
      const prev = mergedChannels.get(key) || { label, visitors: 0, sessions: 0 };
      prev.visitors += val.visitors;
      prev.sessions += val.sessions;
      mergedChannels.set(key, prev);
    }
    for (const [key, val] of postChannelMap.entries()) {
      const label = CHANNEL_LABELS[key] || key;
      const prev = mergedChannels.get(key) || { label, visitors: 0, sessions: 0 };
      prev.visitors += val.visitors.size;
      prev.sessions += val.sessions.size;
      mergedChannels.set(key, prev);
    }

    const totalChannelSessions = Array.from(mergedChannels.values()).reduce(
      (sum, c) => sum + c.sessions,
      0,
    );
    const channels = Array.from(mergedChannels.entries())
      .map(([key, val]) => ({
        key,
        label: val.label,
        visitors: val.visitors,
        events: val.sessions,
        percentage:
          totalChannelSessions > 0
            ? Number(((val.sessions / totalChannelSessions) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => b.events - a.events || b.visitors - a.visitors);

    // Dispositivi
    const devBase = {
      mobile: rollupDevicesTotals.mobile,
      desktop: rollupDevicesTotals.desktop,
      tablet: rollupDevicesTotals.tablet,
    };
    if (includeBreakdown && Array.isArray(latestGa4Breakdown.devices)) {
      for (const d of latestGa4Breakdown.devices) {
        const k: "mobile" | "tablet" | "desktop" =
          d.device === "mobile" || d.device === "tablet" ? d.device : "desktop";
        devBase[k] += Number(d.users || 0);
      }
    }
    const devMobile = devBase.mobile + postDeviceMap.mobile.visitors.size;
    const devDesktop = devBase.desktop + postDeviceMap.desktop.visitors.size;
    const devTablet = devBase.tablet + postDeviceMap.tablet.visitors.size;
    const totalDevUsers = devMobile + devDesktop + devTablet;

    const devices = [
      {
        key: "desktop" as const,
        label: "Computer / Desktop",
        visitors: devDesktop,
        percentage: totalDevUsers > 0 ? Number(((devDesktop / totalDevUsers) * 100).toFixed(1)) : 0,
      },
      {
        key: "mobile" as const,
        label: "Smartphone",
        visitors: devMobile,
        percentage: totalDevUsers > 0 ? Number(((devMobile / totalDevUsers) * 100).toFixed(1)) : 0,
      },
      {
        key: "tablet" as const,
        label: "Tablet",
        visitors: devTablet,
        percentage: totalDevUsers > 0 ? Number(((devTablet / totalDevUsers) * 100).toFixed(1)) : 0,
      },
    ];

    // Top Pagine (GA4 + rollup + live post-sync)
    const mergedPages = new Map<string, { views: number; uniqueVisitors: number }>();
    if (includeBreakdown && Array.isArray(latestGa4Breakdown.topPages)) {
      for (const pg of latestGa4Breakdown.topPages) {
        const path = String(pg.path || "/");
        if (path.startsWith("/admin") || path.startsWith("/.well-known")) continue;
        mergedPages.set(path, {
          views: Number(pg.views || 0),
          uniqueVisitors: Number(pg.uniqueVisitors || 0),
        });
      }
    }
    for (const [path, ps] of rollupPageTotals.entries()) {
      const prev = mergedPages.get(path) || { views: 0, uniqueVisitors: 0 };
      prev.views += ps.views;
      prev.uniqueVisitors += ps.uniqueVisitors;
      mergedPages.set(path, prev);
    }
    for (const [path, ps] of postPageStats.entries()) {
      const prev = mergedPages.get(path) || { views: 0, uniqueVisitors: 0 };
      prev.views += ps.views;
      prev.uniqueVisitors += ps.visitors.size;
      mergedPages.set(path, prev);
    }

    const topPages = Array.from(mergedPages.entries())
      .map(([path, s]) => ({
        path,
        views: s.views,
        uniqueVisitors: s.uniqueVisitors,
      }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 20);

    // Top Prodotti & Top Brand (eventi view_item + pagine /prodotto/<slug> GA4 + /brand/<slug> GA4)
    if (includeBreakdown && Array.isArray(latestGa4Breakdown.topPages)) {
      for (const pg of latestGa4Breakdown.topPages) {
        const path = String(pg.path || "");
        const views = Number(pg.views || 0);
        if (path.startsWith("/prodotto/")) {
          const slug = path.replace(/^\/prodotto\//, "");
          const key = slug.split("-").pop()?.toUpperCase() || slug;
          if (!productStats.has(key)) {
            productStats.set(key, {
              sku: key,
              name: humanizeProductSlug(path),
              brand: "Catalogo Storefront",
              views: 0,
              addToCart: 0,
            });
          }
          productStats.get(key)!.views += views;
        } else if (path.startsWith("/brand/")) {
          const bSlug = path.replace(/^\/brand\//, "");
          if (bSlug) {
            const label = bSlug.charAt(0).toUpperCase() + bSlug.slice(1);
            if (!brandStats.has(label)) brandStats.set(label, { brand: label, views: 0, addToCart: 0 });
            brandStats.get(label)!.views += views;
          }
        }
      }
    }

    const topProducts = Array.from(productStats.values())
      .sort((a, b) => b.addToCart * 3 + b.views - (a.addToCart * 3 + a.views))
      .slice(0, 60);

    const topBrands = Array.from(brandStats.values())
      .sort((a, b) => b.views + b.addToCart * 3 - (a.views + a.addToCart * 3))
      .slice(0, 20);

    // Vendite reali nel periodo (paginato senza tetto 1.000)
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

    // Carrelli reali abbandonati / da recuperare (caldi + mesi potati su R2)
    const allCarts = cartsRes.data || [];
    const recoverableCarts = allCarts.filter((c) => c.status !== "converted");
    const recoverableCartsInRange = startIso
      ? recoverableCarts.filter((c) => String(c.last_activity_at || c.created_at) >= startIso)
      : recoverableCarts;

    const abandonedCartsCount = recoverableCarts.length + coldCartsCount;
    const abandonedCartsValue =
      recoverableCarts.reduce((sum, c) => sum + Number(c.subtotal || 0), 0) + coldCartsValue;
    const abandonedCartsItems =
      recoverableCarts.reduce((sum, c) => sum + Number(c.item_count || 0), 0) + coldCartsItems;

    const effectivePdpVisitors = Math.max(
      pdpVisitors.size + rollupPdpVisitorsSum,
      includeBreakdown ? Number(latestGa4Breakdown?.viewItemUsers || 0) + rollupPdpVisitorsSum : 0,
      productViews > 0 ? Math.min(uniqueVisitors, Math.max(pdpVisitors.size + rollupPdpVisitorsSum, 1)) : 0,
    );
    const effectiveCartUsers = Math.max(
      cartVisitors.size + rollupCartVisitorsSum,
      recoverableCartsInRange.length,
    );
    const effectiveBuyers = Math.max(buyerVisitors.size + rollupBuyerVisitorsSum, onlineSalesCount);

    const pdpRate =
      uniqueVisitors > 0 ? Number(((effectivePdpVisitors / uniqueVisitors) * 100).toFixed(1)) : 0;
    const cartRate =
      effectivePdpVisitors > 0
        ? Number(((effectiveCartUsers / effectivePdpVisitors) * 100).toFixed(1))
        : 0;
    const checkoutRate =
      effectiveCartUsers > 0
        ? Number((((checkoutVisitors.size + rollupCheckoutVisitorsSum) / effectiveCartUsers) * 100).toFixed(1))
        : 0;
    const conversionRate =
      uniqueVisitors > 0 ? Number(((effectiveBuyers / uniqueVisitors) * 100).toFixed(2)) : 0;

    const cartAbandonmentRate =
      effectiveCartUsers + onlineSalesCount > 0
        ? Number(
            (
              (Math.max(0, effectiveCartUsers - effectiveBuyers) /
                Math.max(effectiveCartUsers, effectiveCartUsers + onlineSalesCount)) *
              100
            ).toFixed(1),
          )
        : 0;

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

    const responsePayload = {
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
        scrollEvents: ga4ScrollSum,
        formStartEvents: ga4FormStartSum,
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
        abandonedCartsInRangeCount: recoverableCartsInRange.length + coldCartsCount,
        abandonedCartsValue: Number(abandonedCartsValue.toFixed(2)),
        abandonedCartsItems,
        cartAbandonmentRate,
        conversionRate,
        totalConsents,
        consentUniqueVisitors: consentVisitorsSet.size + coldConsentUniqueVisitorsCount,
        analyticsConsentRate:
          totalConsents > 0 ? Number(((analyticsAccepted / totalConsents) * 100).toFixed(1)) : 0,
        marketingConsentRate:
          totalConsents > 0 ? Number(((marketingAccepted / totalConsents) * 100).toFixed(1)) : 0,
        ga4SyncedAt: latestGa4SyncedAt,
      },
      funnel: {
        visitors: uniqueVisitors,
        productVisitors: effectivePdpVisitors,
        cartVisitors: effectiveCartUsers,
        checkoutVisitors: checkoutVisitors.size + rollupCheckoutVisitorsSum,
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
        autoRotationEnabled: true,
        rawRetentionDays: RAW_ANALYTICS_RETENTION_DAYS,
        hotRetentionDays: COLD_ARCHIVE_RETENTION_DAYS,
        coldArchiveProvider: "Cloudflare R2 (AES-256-GCM)",
        coldArchivesCount: coldArchives.length,
        ga4Synced: ga4Rows.length > 0,
        ga4Configured: Boolean((process.env.NEXT_PUBLIC_GA4_ID || "").trim()),
        gtmConfigured: Boolean((process.env.NEXT_PUBLIC_GTM_ID || "").trim()),
        metaCapiConfigured: Boolean(
          (process.env.META_PIXEL_ID || "").trim() && (process.env.META_CAPI_TOKEN || "").trim(),
        ),
      },
    };

    analyticsMemoryCache.set(rangeKey, {
      expiresAt: Date.now() + ANALYTICS_CACHE_TTL_MS,
      payload: responsePayload,
    });

    return NextResponse.json(responsePayload, {
      headers: { "Cache-Control": "private, max-age=30" },
    });
  } catch (err) {
    console.error("[API Admin Analytics GET] Error:", err);
    return NextResponse.json(
      { success: false, error: "Impossibile caricare le statistiche" },
      { status: 500 },
    );
  }
}
