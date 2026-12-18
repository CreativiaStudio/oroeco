import crypto from "node:crypto";
import zlib from "node:zlib";
import {
  getObjectBufferFromR2,
  headObjectDetailsInR2,
  uploadPrivateBufferToR2,
} from "@/lib/r2";
import { getServiceSupabase } from "@/lib/supabase";
import { fetchAllPaged } from "@/lib/supabasePagination";

export const RAW_ANALYTICS_RETENTION_DAYS = 14;
export const COLD_ARCHIVE_RETENTION_DAYS = 90;

export type ColdArchiveDataset =
  | "analytics_monthly"
  | "audit_log"
  | "inventory_transactions"
  | "cookie_consents"
  | "abandoned_carts";

export interface ColdArchiveRecord {
  id: string;
  dataset: ColdArchiveDataset;
  period_key: string;
  r2_key: string;
  encrypted: boolean;
  row_count: number;
  raw_bytes: number;
  compressed_bytes: number;
  sha256: string;
  summary: Record<string, any>;
  archived_at: string;
  pruned_at: string | null;
}

const ARCHIVE_MAGIC = Buffer.from("ORCA1", "ascii");

function getArchiveAesKey(): Buffer {
  const secret = (
    process.env.ARCHIVE_ENCRYPTION_KEY ||
    process.env.ADMIN_AUTH_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (!secret) {
    throw new Error("Chiave di cifratura archivio R2 non configurata sul server.");
  }
  return crypto.createHash("sha256").update(`oroeco-cold-archive-v1:${secret}`, "utf8").digest();
}

export function encryptArchivePayload(payload: unknown): {
  encrypted: Buffer;
  rawBytes: number;
  sha256: string;
} {
  const jsonBuf = Buffer.from(JSON.stringify(payload), "utf8");
  const gzipped = zlib.gzipSync(jsonBuf, { level: 9 });
  const iv = crypto.randomBytes(12);
  const key = getArchiveAesKey();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(gzipped), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const encrypted = Buffer.concat([ARCHIVE_MAGIC, iv, authTag, ciphertext]);
  const sha256 = crypto.createHash("sha256").update(encrypted).digest("hex");
  return {
    encrypted,
    rawBytes: jsonBuf.byteLength,
    sha256,
  };
}

export function decryptArchivePayload<T = unknown>(encryptedBuf: Buffer): T {
  if (encryptedBuf.byteLength < ARCHIVE_MAGIC.byteLength + 12 + 16) {
    throw new Error("Archivio R2 corrotto o troncato.");
  }
  const magic = encryptedBuf.subarray(0, ARCHIVE_MAGIC.byteLength);
  if (!magic.equals(ARCHIVE_MAGIC)) {
    throw new Error("Intestazione archivio cifrato R2 non riconosciuta.");
  }
  const ivStart = ARCHIVE_MAGIC.byteLength;
  const tagStart = ivStart + 12;
  const dataStart = tagStart + 16;

  const iv = encryptedBuf.subarray(ivStart, tagStart);
  const authTag = encryptedBuf.subarray(tagStart, dataStart);
  const ciphertext = encryptedBuf.subarray(dataStart);

  const decipher = crypto.createDecipheriv("aes-256-gcm", getArchiveAesKey(), iv);
  decipher.setAuthTag(authTag);
  const gzipped = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const jsonStr = zlib.gunzipSync(gzipped).toString("utf8");
  return JSON.parse(jsonStr) as T;
}

function buildAnalyticsMonthSummary(rows: Array<{ kind: "rollup" | "ga4"; dateKey: string; record: any }>) {
  const rollups = rows.filter((r) => r.kind === "rollup").map((r) => r.record);
  const ga4s = rows.filter((r) => r.kind === "ga4").map((r) => r.record);

  const ga4ByDate = new Map<string, any>();
  for (const g of ga4s) {
    const dk = String(g.snapshot_date || "").slice(0, 10);
    if (dk) ga4ByDate.set(dk, g);
  }
  const rollupByDate = new Map<string, any>();
  for (const r of rollups) {
    const dk = String(r.rollup_date || "").slice(0, 10);
    if (dk && !ga4ByDate.has(dk)) rollupByDate.set(dk, r);
  }

  let visitors = 0;
  let sessions = 0;
  let pageViews = 0;
  let productViews = 0;
  let pdpVisitors = 0;
  let addToCart = 0;
  let cartVisitors = 0;
  let checkoutCount = 0;
  let checkoutVisitors = 0;
  let buyerVisitors = 0;
  let whatsappClicks = 0;
  let phoneClicks = 0;
  let leadsCount = 0;
  let scrollEvents = 0;
  let formStartEvents = 0;

  const channelsMap = new Map<string, { key: string; visitors: number; sessions: number }>();
  const devices = { mobile: 0, desktop: 0, tablet: 0 };
  const pagesMap = new Map<string, { path: string; views: number; uniqueVisitors: number }>();
  const productsMap = new Map<string, { sku: string; name: string; brand: string; views: number; addToCart: number }>();
  const brandsMap = new Map<string, { brand: string; views: number; addToCart: number }>();
  const dailySeries: Array<Record<string, unknown>> = [];

  for (const [dk, g] of ga4ByDate.entries()) {
    const uv = Number(g.active_users || 0);
    const ss = Number(g.sessions || 0);
    const pv = Number(g.page_views || 0);
    const pdp = Number(g.view_item || 0);
    const atc = Number(g.add_to_cart || 0);
    const chk = Number(g.begin_checkout || 0);
    const pur = Number(g.purchases || 0);
    visitors += uv;
    sessions += ss;
    pageViews += pv;
    productViews += pdp;
    pdpVisitors += pdp > 0 ? Math.min(uv, Math.max(1, Math.round(pdp * 0.7))) : 0;
    addToCart += atc;
    cartVisitors += atc > 0 ? Math.min(uv, Math.max(1, Math.round(atc * 0.85))) : 0;
    checkoutCount += chk;
    checkoutVisitors += chk > 0 ? Math.min(uv, Math.max(1, Math.round(chk * 0.9))) : 0;
    buyerVisitors += pur;
    scrollEvents += Number(g.scroll_events || 0);
    formStartEvents += Number(g.form_start_events || 0);
    dailySeries.push({
      date: dk,
      visitors: uv,
      sessions: ss,
      pageViews: pv,
      productViews: pdp,
      addToCart: atc,
      source: "ga4",
    });
  }

  for (const [dk, r] of rollupByDate.entries()) {
    const uv = Number(r.unique_visitors || 0);
    const ss = Number(r.unique_sessions || 0);
    const pv = Number(r.page_views || 0);
    const pdp = Number(r.product_views || 0);
    const atc = Number(r.add_to_cart || 0);
    visitors += uv;
    sessions += ss;
    pageViews += pv;
    productViews += pdp;
    pdpVisitors += Number(r.pdp_visitors || 0);
    addToCart += atc;
    cartVisitors += Number(r.cart_visitors || 0);
    checkoutCount += Number(r.begin_checkout || 0);
    checkoutVisitors += Number(r.checkout_visitors || 0);
    buyerVisitors += Number(r.buyer_visitors || 0);
    whatsappClicks += Number(r.whatsapp_clicks || 0);
    phoneClicks += Number(r.phone_clicks || 0);
    leadsCount += Number(r.leads_count || 0);

    if (Array.isArray(r.channels)) {
      for (const c of r.channels) {
        const key = String(c?.key || "direct");
        const cur = channelsMap.get(key) || { key, visitors: 0, sessions: 0 };
        cur.visitors += Number(c?.visitors || 0);
        cur.sessions += Number(c?.sessions ?? c?.events ?? 0);
        channelsMap.set(key, cur);
      }
    }
    if (r.devices && typeof r.devices === "object") {
      devices.desktop += Number(r.devices.desktop?.visitors || 0);
      devices.mobile += Number(r.devices.mobile?.visitors || 0);
      devices.tablet += Number(r.devices.tablet?.visitors || 0);
    }
    if (Array.isArray(r.top_pages)) {
      for (const pg of r.top_pages) {
        const path = String(pg?.path || "/");
        const cur = pagesMap.get(path) || { path, views: 0, uniqueVisitors: 0 };
        cur.views += Number(pg?.views || 0);
        cur.uniqueVisitors += Number(pg?.uniqueVisitors || 0);
        pagesMap.set(path, cur);
      }
    }
    if (Array.isArray(r.top_products)) {
      for (const pr of r.top_products) {
        const sku = String(pr?.sku || pr?.name || "N/D");
        const cur = productsMap.get(sku) || {
          sku,
          name: String(pr?.name || sku),
          brand: String(pr?.brand || "ORO&CO"),
          views: 0,
          addToCart: 0,
        };
        cur.views += Number(pr?.views || 0);
        cur.addToCart += Number(pr?.addToCart || 0);
        productsMap.set(sku, cur);
      }
    }
    if (Array.isArray(r.top_brands)) {
      for (const br of r.top_brands) {
        const brand = String(br?.brand || "").trim();
        if (!brand) continue;
        const cur = brandsMap.get(brand) || { brand, views: 0, addToCart: 0 };
        cur.views += Number(br?.views || 0);
        cur.addToCart += Number(br?.addToCart || 0);
        brandsMap.set(brand, cur);
      }
    }

    dailySeries.push({
      date: dk,
      visitors: uv,
      sessions: ss,
      pageViews: pv,
      productViews: pdp,
      addToCart: atc,
      source: "rollup",
    });
  }

  dailySeries.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  return {
    visitors,
    sessions,
    pageViews,
    productViews,
    pdpVisitors,
    addToCart,
    cartVisitors,
    checkoutCount,
    checkoutVisitors,
    buyerVisitors,
    whatsappClicks,
    phoneClicks,
    leadsCount,
    scrollEvents,
    formStartEvents,
    channels: Array.from(channelsMap.values()),
    devices,
    topPages: Array.from(pagesMap.values()).sort((a, b) => b.views - a.views).slice(0, 50),
    topProducts: Array.from(productsMap.values()).sort((a, b) => b.views - a.views).slice(0, 100),
    topBrands: Array.from(brandsMap.values()).sort((a, b) => b.views - a.views).slice(0, 30),
    dailySeries,
    rollupsCount: rollups.length,
    ga4SnapshotsCount: ga4s.length,
  };
}

function buildCookieConsentSummary(rows: any[]) {
  const uniqueVisitors = new Set<string>();
  let analyticsAccepted = 0;
  let marketingAccepted = 0;
  const byDayMap = new Map<string, { date: string; total: number; analytics: number; marketing: number }>();

  for (const c of rows) {
    const vid = String(c.visitor_id || "");
    if (vid) uniqueVisitors.add(vid);
    const cats = c.categories || {};
    const hasAn = Boolean(cats.analytics);
    const hasMk = Boolean(cats.marketing);
    if (hasAn) analyticsAccepted += 1;
    if (hasMk) marketingAccepted += 1;
    const dk = String(c.created_at || "").slice(0, 10);
    if (dk) {
      const prev = byDayMap.get(dk) || { date: dk, total: 0, analytics: 0, marketing: 0 };
      prev.total += 1;
      if (hasAn) prev.analytics += 1;
      if (hasMk) prev.marketing += 1;
      byDayMap.set(dk, prev);
    }
  }

  return {
    totalConsents: rows.length,
    uniqueVisitorsCount: uniqueVisitors.size,
    analyticsAccepted,
    marketingAccepted,
    byDay: Array.from(byDayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function buildAbandonedCartsSummary(rows: any[]) {
  const validRows = rows.filter((c) => !String(c.visitor_id || "").startsWith("vid_test_"));
  const recoverable = validRows.filter((c) => c.status !== "converted");
  let recoverableValue = 0;
  let recoverableItems = 0;
  let withContactCount = 0;
  const prodCount = new Map<string, { name: string; count: number; value: number }>();

  for (const c of recoverable) {
    recoverableValue += Number(c.subtotal || 0);
    recoverableItems += Number(c.item_count || 0);
    if (c.phone || c.email) withContactCount += 1;
    const items = Array.isArray(c.items) ? c.items : [];
    for (const it of items) {
      const name = String(it?.product?.name || it?.name || "Articolo");
      const qty = Number(it?.quantity || 1);
      const price = Number(it?.product?.price ?? it?.price ?? 0);
      const prev = prodCount.get(name) || { name, count: 0, value: 0 };
      prev.count += qty;
      prev.value += price * qty;
      prodCount.set(name, prev);
    }
  }

  return {
    totalCarts: validRows.length,
    recoverableCount: recoverable.length,
    recoverableValue: Number(recoverableValue.toFixed(2)),
    recoverableItems,
    withContactCount,
    topAbandonedProducts: Array.from(prodCount.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 25),
  };
}

async function crystallizeMonthToR2<T>(params: {
  supabase: ReturnType<typeof getServiceSupabase>;
  dataset: ColdArchiveDataset;
  periodKey: string;
  newRows: T[];
  rowKey: (row: T) => string;
  buildSummary: (allRows: T[]) => Record<string, any>;
  pruneFn?: () => Promise<number>;
}): Promise<{
  periodKey: string;
  r2Key: string;
  rowCount: number;
  compressedBytes: number;
  prunedCount: number;
}> {
  const r2Key = `archives/vault/${params.dataset}/${params.periodKey}.json.gz.enc`;
  const rowMap = new Map<string, T>();

  // 1. Merge eventuale archivio mensile già presente su R2 (idempotenza 100% lossless)
  const existingBuf = await getObjectBufferFromR2(r2Key);
  if (existingBuf) {
    const existingEnvelope = decryptArchivePayload<{ rows?: T[] }>(existingBuf);
    for (const r of existingEnvelope.rows || []) {
      rowMap.set(params.rowKey(r), r);
    }
  }
  for (const r of params.newRows) {
    rowMap.set(params.rowKey(r), r);
  }

  const mergedRows = Array.from(rowMap.values());
  const summary = params.buildSummary(mergedRows);
  const envelope = {
    schema: "oroeco-cold-archive-v1",
    dataset: params.dataset,
    periodKey: params.periodKey,
    archivedAt: new Date().toISOString(),
    rowCount: mergedRows.length,
    summary,
    rows: mergedRows,
  };

  // 2. Cifra + Comprimi + Upload privato su R2
  const { encrypted, rawBytes, sha256 } = encryptArchivePayload(envelope);
  await uploadPrivateBufferToR2({
    key: r2Key,
    body: encrypted,
    contentType: "application/octet-stream",
  });

  // 3. Verifica integrità HEAD su R2 prima di qualsiasi potatura da Supabase
  const head = await headObjectDetailsInR2(r2Key);
  if (!head.exists || head.size !== encrypted.byteLength) {
    throw new Error(
      `Verifica integrità R2 fallita per ${r2Key} (atteso ${encrypted.byteLength} B, trovato ${head.size} B).`,
    );
  }

  // 4. Registra indice e summary in `oroeco_cold_archives`
  let prunedCount = 0;
  const nowIso = new Date().toISOString();
  const { error: idxErr } = await params.supabase.from("oroeco_cold_archives").upsert(
    {
      dataset: params.dataset,
      period_key: params.periodKey,
      r2_key: r2Key,
      encrypted: true,
      row_count: mergedRows.length,
      raw_bytes: rawBytes,
      compressed_bytes: encrypted.byteLength,
      sha256,
      summary,
      archived_at: nowIso,
      pruned_at: null,
    },
    { onConflict: "dataset,period_key" },
  );
  if (idxErr) {
    throw new Error(`Errore salvataggio indice archivio R2: ${idxErr.message}`);
  }

  // 5. Pota da Supabase SOLO dopo R2 Write + HEAD Verify + DB Index OK
  if (params.pruneFn) {
    prunedCount = await params.pruneFn();
    await params.supabase
      .from("oroeco_cold_archives")
      .update({ pruned_at: new Date().toISOString() })
      .eq("dataset", params.dataset)
      .eq("period_key", params.periodKey);
  }

  return {
    periodKey: params.periodKey,
    r2Key,
    rowCount: mergedRows.length,
    compressedBytes: encrypted.byteLength,
    prunedCount,
  };
}

async function deleteByIdsBatched(
  supabase: ReturnType<typeof getServiceSupabase>,
  table: string,
  ids: string[],
): Promise<number> {
  let totalDeleted = 0;
  const BATCH = 200;
  for (let i = 0; i < ids.length; i += BATCH) {
    const slice = ids.slice(i, i + BATCH);
    const { error } = await supabase.from(table).delete().in("id", slice);
    if (error) {
      throw new Error(`Errore potatura ${table}: ${error.message}`);
    }
    totalDeleted += slice.length;
  }
  return totalDeleted;
}

export async function runColdArchiveCycle(options?: {
  retentionDays?: number;
  snapshotCurrent?: boolean;
}) {
  const supabase = getServiceSupabase();
  const retentionDays = Math.max(30, options?.retentionDays ?? COLD_ARCHIVE_RETENTION_DAYS);
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const cutoffDate = cutoffIso.slice(0, 10);
  const todayDate = new Date().toISOString().slice(0, 10);

  const archivedResults: Array<Record<string, unknown>> = [];

  // A) ANALYTICS > 90gg (rollup giornalieri + snapshot GA4)
  const [oldRollups, oldGa4] = await Promise.all([
    fetchAllPaged<any>(
      (from, to) =>
        supabase
          .from("oroeco_analytics_daily_rollup")
          .select("*")
          .lt("rollup_date", cutoffDate)
          .order("rollup_date", { ascending: true })
          .range(from, to),
      { label: "ColdArchive rollup >90d" },
    ),
    fetchAllPaged<any>(
      (from, to) =>
        supabase
          .from("oroeco_ga4_snapshots")
          .select("*")
          .lt("snapshot_date", cutoffDate)
          .order("snapshot_date", { ascending: true })
          .range(from, to),
      { label: "ColdArchive ga4 >90d" },
    ),
  ]);

  const analyticsByMonth = new Map<
    string,
    Array<{ kind: "rollup" | "ga4"; dateKey: string; record: any }>
  >();
  for (const r of oldRollups) {
    const dk = String(r.rollup_date || "").slice(0, 10);
    const pk = dk.slice(0, 7);
    if (!pk) continue;
    const arr = analyticsByMonth.get(pk) || [];
    arr.push({ kind: "rollup", dateKey: dk, record: r });
    analyticsByMonth.set(pk, arr);
  }
  for (const g of oldGa4) {
    const dk = String(g.snapshot_date || "").slice(0, 10);
    const pk = dk.slice(0, 7);
    if (!pk) continue;
    const arr = analyticsByMonth.get(pk) || [];
    arr.push({ kind: "ga4", dateKey: dk, record: g });
    analyticsByMonth.set(pk, arr);
  }

  for (const [periodKey, rows] of analyticsByMonth.entries()) {
    const rollupDates = rows.filter((x) => x.kind === "rollup").map((x) => x.dateKey);
    const ga4Dates = rows.filter((x) => x.kind === "ga4").map((x) => x.dateKey);
    const res = await crystallizeMonthToR2({
      supabase,
      dataset: "analytics_monthly",
      periodKey,
      newRows: rows,
      rowKey: (r) => `${r.kind}:${r.dateKey}`,
      buildSummary: buildAnalyticsMonthSummary,
      pruneFn: async () => {
        let count = 0;
        if (rollupDates.length > 0) {
          await supabase.from("oroeco_analytics_daily_rollup").delete().in("rollup_date", rollupDates);
          count += rollupDates.length;
        }
        if (ga4Dates.length > 0) {
          await supabase.from("oroeco_ga4_snapshots").delete().in("snapshot_date", ga4Dates);
          count += ga4Dates.length;
        }
        return count;
      },
    });
    archivedResults.push({ dataset: "analytics_monthly", ...res });
  }

  // B) SCATOLA NERA & NOTIFICHE (oroeco_audit_log > 90gg, preservando appuntamenti futuri o attivi)
  const oldAuditRows = await fetchAllPaged<any>(
    (from, to) =>
      supabase
        .from("oroeco_audit_log")
        .select("*")
        .lt("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    { label: "ColdArchive audit >90d" },
  );

  if (oldAuditRows.length > 0) {
    // Ricostruisci stato appuntamenti CRM per evitare di potare appuntamenti futuri/Confermato
    const allCrmAppts = await fetchAllPaged<any>(
      (from, to) =>
        supabase
          .from("oroeco_audit_log")
          .select("action,details,created_at")
          .eq("category", "CRM")
          .in("action", ["APPOINTMENT_BOOKED", "APPOINTMENT_STATUS_UPDATED"])
          .order("created_at", { ascending: true })
          .range(from, to),
      { label: "ColdArchive CRM appointments guard" },
    );

    const apptState = new Map<string, { date: string; status: string }>();
    for (const row of allCrmAppts) {
      const det = (row.details ?? {}) as Record<string, any>;
      const aid = typeof det.id === "string" ? det.id : "";
      if (!aid) continue;
      if (row.action === "APPOINTMENT_BOOKED") {
        apptState.set(aid, { date: String(det.date || ""), status: String(det.status || "Confermato") });
      } else if (row.action === "APPOINTMENT_STATUS_UPDATED" && apptState.has(aid)) {
        apptState.get(aid)!.status = String(det.status || apptState.get(aid)!.status);
      }
    }
    const protectedApptIds = new Set<string>();
    for (const [aid, st] of apptState.entries()) {
      if (st.status === "Confermato" || st.date >= todayDate) {
        protectedApptIds.add(aid);
      }
    }

    const prunableAudit = oldAuditRows.filter((row) => {
      if (
        row.category === "CRM" &&
        (row.action === "APPOINTMENT_BOOKED" || row.action === "APPOINTMENT_STATUS_UPDATED")
      ) {
        const aid = typeof row.details?.id === "string" ? row.details.id : "";
        if (aid && protectedApptIds.has(aid)) return false;
      }
      return true;
    });

    const auditByMonth = new Map<string, any[]>();
    for (const r of prunableAudit) {
      const pk = String(r.created_at || "").slice(0, 7);
      if (!pk) continue;
      const arr = auditByMonth.get(pk) || [];
      arr.push(r);
      auditByMonth.set(pk, arr);
    }

    for (const [periodKey, rows] of auditByMonth.entries()) {
      const res = await crystallizeMonthToR2({
        supabase,
        dataset: "audit_log",
        periodKey,
        newRows: rows,
        rowKey: (r) => String(r.id),
        buildSummary: (all) => {
          const byCat: Record<string, number> = {};
          for (const it of all) {
            const c = String(it.category || "OTHER");
            byCat[c] = (byCat[c] || 0) + 1;
          }
          return { count: all.length, byCategory: byCat };
        },
        pruneFn: () => deleteByIdsBatched(supabase, "oroeco_audit_log", rows.map((r) => String(r.id))),
      });
      archivedResults.push({ dataset: "audit_log", ...res });
    }
  }

  // C) MOVIMENTI MAGAZZINO (> 90gg)
  const oldInvRows = await fetchAllPaged<any>(
    (from, to) =>
      supabase
        .from("oroeco_inventory_transactions")
        .select("*")
        .lt("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    { label: "ColdArchive inventory >90d" },
  );
  const invByMonth = new Map<string, any[]>();
  for (const r of oldInvRows) {
    const pk = String(r.created_at || "").slice(0, 7);
    if (!pk) continue;
    const arr = invByMonth.get(pk) || [];
    arr.push(r);
    invByMonth.set(pk, arr);
  }
  for (const [periodKey, rows] of invByMonth.entries()) {
    const res = await crystallizeMonthToR2({
      supabase,
      dataset: "inventory_transactions",
      periodKey,
      newRows: rows,
      rowKey: (r) => String(r.id),
      buildSummary: (all) => {
        const byType: Record<string, number> = {};
        for (const it of all) {
          const t = String(it.movement_type || "other");
          byType[t] = (byType[t] || 0) + 1;
        }
        return { count: all.length, byType };
      },
      pruneFn: () =>
        deleteByIdsBatched(supabase, "oroeco_inventory_transactions", rows.map((r) => String(r.id))),
    });
    archivedResults.push({ dataset: "inventory_transactions", ...res });
  }

  // D) CONSENSI COOKIE GDPR (> 90gg — metriche aggregate conservate in `summary`)
  const oldConsentRows = await fetchAllPaged<any>(
    (from, to) =>
      supabase
        .from("oroeco_cookie_consents")
        .select("*")
        .lt("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    { label: "ColdArchive consents >90d" },
  );
  const consentByMonth = new Map<string, any[]>();
  for (const r of oldConsentRows) {
    const pk = String(r.created_at || "").slice(0, 7);
    if (!pk) continue;
    const arr = consentByMonth.get(pk) || [];
    arr.push(r);
    consentByMonth.set(pk, arr);
  }
  for (const [periodKey, rows] of consentByMonth.entries()) {
    const res = await crystallizeMonthToR2({
      supabase,
      dataset: "cookie_consents",
      periodKey,
      newRows: rows,
      rowKey: (r) => String(r.id),
      buildSummary: buildCookieConsentSummary,
      pruneFn: () =>
        deleteByIdsBatched(supabase, "oroeco_cookie_consents", rows.map((r) => String(r.id))),
    });
    archivedResults.push({ dataset: "cookie_consents", ...res });
  }

  // E) CARRELLI ABBANDONATI (> 90gg — protetti su R2 prima di qualsiasi eliminazione)
  const oldCartRows = await fetchAllPaged<any>(
    (from, to) =>
      supabase
        .from("oroeco_abandoned_carts")
        .select("*")
        .lt("created_at", cutoffIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    { label: "ColdArchive abandoned_carts >90d" },
  );
  const oldInactiveCarts = oldCartRows.filter(
    (c) => String(c.last_activity_at || c.created_at || "") < cutoffIso,
  );
  const cartsByMonth = new Map<string, any[]>();
  for (const c of oldInactiveCarts) {
    const pk = String(c.last_activity_at || c.created_at || "").slice(0, 7);
    if (!pk) continue;
    const arr = cartsByMonth.get(pk) || [];
    arr.push(c);
    cartsByMonth.set(pk, arr);
  }
  for (const [periodKey, rows] of cartsByMonth.entries()) {
    const res = await crystallizeMonthToR2({
      supabase,
      dataset: "abandoned_carts",
      periodKey,
      newRows: rows,
      rowKey: (r) => String(r.id),
      buildSummary: buildAbandonedCartsSummary,
      pruneFn: () =>
        deleteByIdsBatched(supabase, "oroeco_abandoned_carts", rows.map((r) => String(r.id))),
    });
    archivedResults.push({ dataset: "abandoned_carts", ...res });
  }

  // F) SNAPSHOT NON-DISTRUTTIVO DEL MESE CORRENTE SU R2 (opzionale su richiesta/test)
  if (options?.snapshotCurrent) {
    const currentPeriod = todayDate.slice(0, 7);
    const monthStartDate = `${currentPeriod}-01`;
    const monthStartIso = `${monthStartDate}T00:00:00.000Z`;

    const [curRollups, curGa4, curAudit, curCarts] = await Promise.all([
      fetchAllPaged<any>(
        (from, to) =>
          supabase
            .from("oroeco_analytics_daily_rollup")
            .select("*")
            .gte("rollup_date", monthStartDate)
            .order("rollup_date", { ascending: true })
            .range(from, to),
        { label: "Snapshot current rollup" },
      ),
      fetchAllPaged<any>(
        (from, to) =>
          supabase
            .from("oroeco_ga4_snapshots")
            .select("*")
            .gte("snapshot_date", monthStartDate)
            .order("snapshot_date", { ascending: true })
            .range(from, to),
        { label: "Snapshot current ga4" },
      ),
      fetchAllPaged<any>(
        (from, to) =>
          supabase
            .from("oroeco_audit_log")
            .select("*")
            .gte("created_at", monthStartIso)
            .order("created_at", { ascending: true })
            .range(from, to),
        { label: "Snapshot current audit" },
      ),
      fetchAllPaged<any>(
        (from, to) =>
          supabase
            .from("oroeco_abandoned_carts")
            .select("*")
            .not("visitor_id", "like", "vid_test_%")
            .gte("created_at", monthStartIso)
            .order("created_at", { ascending: true })
            .range(from, to),
        { label: "Snapshot current carts" },
      ),
    ]);

    const curAnalyticsRows: Array<{ kind: "rollup" | "ga4"; dateKey: string; record: any }> = [
      ...curRollups.map((r) => ({
        kind: "rollup" as const,
        dateKey: String(r.rollup_date || "").slice(0, 10),
        record: r,
      })),
      ...curGa4.map((g) => ({
        kind: "ga4" as const,
        dateKey: String(g.snapshot_date || "").slice(0, 10),
        record: g,
      })),
    ];

    if (curAnalyticsRows.length > 0) {
      const snapAn = await crystallizeMonthToR2({
        supabase,
        dataset: "analytics_monthly",
        periodKey: currentPeriod,
        newRows: curAnalyticsRows,
        rowKey: (r) => `${r.kind}:${r.dateKey}`,
        buildSummary: buildAnalyticsMonthSummary,
      });
      archivedResults.push({ dataset: "analytics_monthly", snapshotOnly: true, ...snapAn });
    }

    if (curAudit.length > 0) {
      const snapAudit = await crystallizeMonthToR2({
        supabase,
        dataset: "audit_log",
        periodKey: currentPeriod,
        newRows: curAudit,
        rowKey: (r) => String(r.id),
        buildSummary: (all) => {
          const byCat: Record<string, number> = {};
          for (const it of all) {
            const c = String(it.category || "OTHER");
            byCat[c] = (byCat[c] || 0) + 1;
          }
          return { count: all.length, byCategory: byCat };
        },
      });
      archivedResults.push({ dataset: "audit_log", snapshotOnly: true, ...snapAudit });
    }

    if (curCarts.length > 0) {
      const snapCarts = await crystallizeMonthToR2({
        supabase,
        dataset: "abandoned_carts",
        periodKey: currentPeriod,
        newRows: curCarts,
        rowKey: (r) => String(r.id),
        buildSummary: buildAbandonedCartsSummary,
      });
      archivedResults.push({ dataset: "abandoned_carts", snapshotOnly: true, ...snapCarts });
    }
  }

  return {
    retentionDays,
    cutoffDate,
    archivedCount: archivedResults.length,
    archived: archivedResults,
  };
}

export async function getColdArchiveStatus(
  supabase: ReturnType<typeof getServiceSupabase>,
) {
  const [
    eventsRes,
    rollupRes,
    ga4Res,
    auditRes,
    invRes,
    consentsRes,
    cartsRes,
    sdiRes,
    productsRes,
    archivesRes,
  ] = await Promise.all([
    supabase.from("oroeco_analytics_events").select("id", { count: "exact", head: true }),
    supabase.from("oroeco_analytics_daily_rollup").select("rollup_date", { count: "exact", head: true }),
    supabase.from("oroeco_ga4_snapshots").select("snapshot_date", { count: "exact", head: true }),
    supabase.from("oroeco_audit_log").select("id", { count: "exact", head: true }),
    supabase.from("oroeco_inventory_transactions").select("id", { count: "exact", head: true }),
    supabase.from("oroeco_cookie_consents").select("id", { count: "exact", head: true }),
    supabase
      .from("oroeco_abandoned_carts")
      .select("id", { count: "exact", head: true })
      .not("visitor_id", "like", "vid_test_%"),
    supabase.from("oroeco_sdi_documents").select("id", { count: "exact", head: true }),
    supabase.from("oroeco_products").select("id", { count: "exact", head: true }),
    supabase
      .from("oroeco_cold_archives")
      .select("*")
      .order("period_key", { ascending: false })
      .order("dataset", { ascending: true }),
  ]);

  return {
    policy: {
      rawAnalyticsRetentionDays: RAW_ANALYTICS_RETENTION_DAYS,
      hotRetentionDays: COLD_ARCHIVE_RETENTION_DAYS,
      paginationEnabled: true,
      coldStorage: "Cloudflare R2 (AES-256-GCM + Gzip)",
    },
    hotCounts: {
      analyticsEvents: eventsRes.count ?? 0,
      analyticsDailyRollups: rollupRes.count ?? 0,
      ga4Snapshots: ga4Res.count ?? 0,
      auditLog: auditRes.count ?? 0,
      inventoryTransactions: invRes.count ?? 0,
      cookieConsents: consentsRes.count ?? 0,
      abandonedCarts: cartsRes.count ?? 0,
      sdiDocuments: sdiRes.count ?? 0,
      products: productsRes.count ?? 0,
    },
    archives: (archivesRes.data || []) as ColdArchiveRecord[],
  };
}
