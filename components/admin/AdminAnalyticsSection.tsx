"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Database,
  Download,
  Eye,
  Globe,
  HardDrive,
  Laptop,
  Loader2,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn, formatPrice } from "@/lib/utils";

type RangeOption = "today" | "7d" | "30d" | "90d" | "all";
type DetailTab = "pages" | "products" | "daily" | "brands";

interface AnalyticsPayload {
  success: boolean;
  range: RangeOption;
  summary: {
    uniqueVisitors: number;
    uniqueSessions: number;
    pageViews: number;
    pagesPerSession: number;
    productViews: number;
    addToCartCount: number;
    checkoutCount: number;
    scrollEvents?: number;
    formStartEvents?: number;
    onlinePurchases: number;
    storeSalesCount: number;
    totalRevenue: number;
    onlineRevenue: number;
    storeRevenue: number;
    aov: number;
    whatsappClicks: number;
    phoneClicks: number;
    appointmentsCount: number;
    abandonedCartsCount: number;
    abandonedCartsInRangeCount: number;
    abandonedCartsValue: number;
    abandonedCartsItems: number;
    cartAbandonmentRate: number;
    conversionRate: number;
    totalConsents: number;
    consentUniqueVisitors: number;
    analyticsConsentRate: number;
    marketingConsentRate: number;
    ga4SyncedAt?: string | null;
  };
  funnel: {
    visitors: number;
    productVisitors: number;
    cartVisitors: number;
    checkoutVisitors: number;
    buyers: number;
    pdpRate: number;
    cartRate: number;
    checkoutRate: number;
  };
  dailySeries: Array<{
    date: string;
    label: string;
    visitors: number;
    sessions: number;
    pageViews: number;
    productViews: number;
    addToCart: number;
  }>;
  channels: Array<{
    key: string;
    label: string;
    visitors: number;
    events: number;
    percentage: number;
  }>;
  devices: Array<{
    key: "mobile" | "desktop" | "tablet";
    label: string;
    visitors: number;
    percentage: number;
  }>;
  topPages: Array<{ path: string; views: number; uniqueVisitors: number }>;
  topProducts: Array<{ sku: string; name: string; brand: string; views: number; addToCart: number }>;
  topBrands: Array<{ brand: string; views: number; addToCart: number }>;
  consentsByDay: Array<{ date: string; label: string; uniqueVisitors: number; analyticsAccepted: number }>;
  abandonedCarts: Array<{
    id: string;
    visitorId: string;
    email: string | null;
    phone: string | null;
    subtotal: number;
    itemCount: number;
    status: string;
    syncedToN8n: boolean;
    lastActivityAt: string;
    items: Array<{
      name: string;
      brand: string;
      sku: string;
      price: number;
      quantity: number;
      variantLabel?: string;
    }>;
  }>;
  trackingStatus: {
    firstPartyEnabled: boolean;
    ga4Synced?: boolean;
    ga4Configured: boolean;
    gtmConfigured: boolean;
    metaCapiConfigured: boolean;
  };
}

const RANGE_OPTIONS: { id: RangeOption; label: string }[] = [
  { id: "today", label: "Oggi" },
  { id: "7d", label: "7 giorni" },
  { id: "30d", label: "30 giorni" },
  { id: "90d", label: "90 giorni" },
  { id: "all", label: "Tutto" },
];

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("it-IT", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function waPhoneUrl(phone: string, itemsText: string): string {
  const digits = phone.replace(/[^0-9+]/g, "").replace(/^\+/, "");
  const normalized = digits.startsWith("39") ? digits : `39${digits}`;
  const msg = encodeURIComponent(
    `Ciao da ORO&CO Gioielleria! Abbiamo notato che avevi lasciato nel carrello: ${itemsText}. Se hai bisogno di assistenza o vuoi completare l'ordine siamo a disposizione.`,
  );
  return `https://wa.me/${normalized}?text=${msg}`;
}

export function AdminAnalyticsSection() {
  const [range, setRange] = useState<RangeOption>("7d");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Controlli serie visibili sul grafico a linee Recharts
  const [showSessions, setShowSessions] = useState(true);
  const [showPageViews, setShowPageViews] = useState(true);
  const [showProductViews, setShowProductViews] = useState(true);

  // Controlli tabella analitica interattiva stile Creativia ClientsTableView
  const [detailTab, setDetailTab] = useState<DetailTab>("pages");
  const [tableSearch, setTableSearch] = useState("");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  const loadAnalytics = useCallback(async (selectedRange: RangeOption) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics?range=${selectedRange}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Errore caricamento statistiche (${res.status})`);
      }
      setData(json as AnalyticsPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Errore di connessione alle statistiche");
    } finally {
      setLoading(false);
    }
  }, []);

  // Stato Salute DB Supabase & Archivio Freddo Cloudflare R2
  const [archiveStatus, setArchiveStatus] = useState<{
    policy: {
      rawAnalyticsRetentionDays: number;
      hotRetentionDays: number;
      paginationEnabled: boolean;
      coldStorage: string;
    };
    hotCounts: Record<string, number>;
    archives: Array<{
      id: string;
      dataset: string;
      period_key: string;
      row_count: number;
      raw_bytes: number;
      compressed_bytes: number;
      archived_at: string;
      pruned_at: string | null;
    }>;
  } | null>(null);
  const [archiveActionLoading, setArchiveActionLoading] = useState<"snapshot" | "rotate" | null>(null);
  const [archiveMessage, setArchiveMessage] = useState<string | null>(null);
  const [archiveViewer, setArchiveViewer] = useState<{
    loading: boolean;
    title: string;
    dataset: string;
    periodKey: string;
    summary: Record<string, any>;
    rows: any[];
    error?: string;
  } | null>(null);
  const [archiveViewerSearch, setArchiveViewerSearch] = useState("");

  const handleViewArchive = async (arch: { id: string; dataset: string; period_key: string }) => {
    setArchiveViewerSearch("");
    setArchiveViewer({
      loading: true,
      title: `${arch.dataset} — ${arch.period_key}`,
      dataset: arch.dataset,
      periodKey: arch.period_key,
      summary: {},
      rows: [],
    });
    try {
      const res = await fetch(`/api/admin/archives?view=${arch.id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        setArchiveViewer((prev) =>
          prev ? { ...prev, loading: false, error: json?.error || "Errore lettura R2." } : null,
        );
        return;
      }
      setArchiveViewer({
        loading: false,
        title: `${arch.dataset} — ${arch.period_key}`,
        dataset: arch.dataset,
        periodKey: arch.period_key,
        summary: json.data?.summary || json.archive?.summary || {},
        rows: Array.isArray(json.data?.rows) ? json.data.rows : [],
      });
    } catch {
      setArchiveViewer((prev) =>
        prev ? { ...prev, loading: false, error: "Errore di rete verso archivio R2." } : null,
      );
    }
  };

  const loadArchiveStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/archives", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.ok && json.hotCounts) {
        setArchiveStatus({
          policy: json.policy,
          hotCounts: json.hotCounts,
          archives: json.archives || [],
        });
      }
    } catch {
      /* ignore */
    }
  }, []);

  const handleRunArchiveAction = async (action: "snapshot_current" | "run_now") => {
    setArchiveActionLoading(action === "snapshot_current" ? "snapshot" : "rotate");
    setArchiveMessage(null);
    try {
      const res = await fetch("/api/admin/archives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        setArchiveMessage(json?.error || "Errore durante l'operazione di archiviazione R2.");
        return;
      }
      if (json.hotCounts) {
        setArchiveStatus({
          policy: json.policy,
          hotCounts: json.hotCounts,
          archives: json.archives || [],
        });
      }
      const n = json.result?.archivedCount ?? 0;
      setArchiveMessage(
        action === "snapshot_current"
          ? `Snapshot cifrato AES-256-GCM salvato su Cloudflare R2 (${n} archivi aggiornati senza potare i dati attuali).`
          : `Rotazione completata: ${n} pacchetti > 90 giorni cristallizzati su Cloudflare R2 e liberati da Supabase.`,
      );
    } finally {
      setArchiveActionLoading(null);
    }
  };

  useEffect(() => {
    void loadAnalytics(range);
  }, [range, loadAnalytics]);

  useEffect(() => {
    void loadArchiveStatus();
  }, [loadArchiveStatus]);

  const summary = data?.summary;
  const funnel = data?.funnel;
  const maxPageViews = Math.max(1, ...(data?.topPages || []).map((p) => p.views));
  const funnelMax = Math.max(
    1,
    funnel?.visitors || 0,
    funnel?.productVisitors || 0,
    funnel?.cartVisitors || 0,
  );

  const filteredPages = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = (data?.topPages || []).filter((p) =>
      !q ? true : p.path.toLowerCase().includes(q),
    );
    return [...list].sort((a, b) => (sortDir === "desc" ? b.views - a.views : a.views - b.views));
  }, [data?.topPages, tableSearch, sortDir]);

  const filteredProducts = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = (data?.topProducts || []).filter((p) =>
      !q
        ? true
        : p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q),
    );
    return [...list].sort((a, b) =>
      sortDir === "desc" ? b.views - a.views : a.views - b.views,
    );
  }, [data?.topProducts, tableSearch, sortDir]);

  const filteredBrands = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = (data?.topBrands || []).filter((b) =>
      !q ? true : b.brand.toLowerCase().includes(q),
    );
    return [...list].sort((a, b) =>
      sortDir === "desc" ? b.views - a.views : a.views - b.views,
    );
  }, [data?.topBrands, tableSearch, sortDir]);

  const filteredDaily = useMemo(() => {
    const list = data?.dailySeries || [];
    return [...list].sort((a, b) =>
      sortDir === "desc" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date),
    );
  }, [data?.dailySeries, sortDir]);

  const toggleSort = () => setSortDir((d) => (d === "desc" ? "asc" : "desc"));

  return (
    <div className="space-y-6">
      {/* Header + Filtri periodo */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[0.65rem] font-bold uppercase tracking-[0.22em] text-[#C5A059]">
            <Activity className="h-3.5 w-3.5" />
            Cruscotto Analytics &amp; Telemetria Server-Side
          </p>
          <h2 className="mt-1 font-serif text-2xl font-bold text-ink">
            Statistiche &amp; Traffico
          </h2>
          <p className="mt-1 text-xs text-graphite">
            Visite, comportamento utenti, canali di provenienza e carrelli reali da recuperare.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-sm border border-[#E5E0D5] bg-white p-1">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={cn(
                  "rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                  range === opt.id
                    ? "bg-[#012236] text-[#C5A059]"
                    : "text-graphite hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => loadAnalytics(range)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:border-[#C5A059] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Aggiorna
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-sm border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      {/* 4 KPI Cards in stile Creativia EcommerceMetricsCard */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="relative overflow-hidden rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Visitatori Unici Sito
            </p>
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-[#F8F7F4] text-[#C5A059]">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-ink">
            {summary ? summary.uniqueVisitors.toLocaleString("it-IT") : "—"}
          </p>
          <p className="mt-2 text-xs text-graphite">
            {summary
              ? `${summary.uniqueSessions.toLocaleString("it-IT")} sessioni · ${summary.pagesPerSession} pag/sessione`
              : "Sincronizzazione..."}
          </p>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-[#C5A059] to-[#E5C885]" />
        </article>

        <article className="relative overflow-hidden rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Visualizzazioni &amp; Prodotti
            </p>
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-[#F8F7F4] text-[#012236]">
              <Eye className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-ink">
            {summary ? summary.pageViews.toLocaleString("it-IT") : "—"}
          </p>
          <p className="mt-2 text-xs text-graphite">
            {summary
              ? `${summary.productViews.toLocaleString("it-IT")} schede prodotto · ${summary.scrollEvents ?? 0} scroll profondi`
              : "Sincronizzazione..."}
          </p>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-[#012236] to-[#1b4965]" />
        </article>

        <article className="relative overflow-hidden rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Carrelli da Recuperare
            </p>
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-amber-50 text-amber-700">
              <ShoppingCart className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-ink">
            {summary ? `${summary.abandonedCartsCount}` : "—"}
          </p>
          <p className="mt-2 text-xs text-graphite">
            {summary
              ? `Valore reale: ${formatPrice(summary.abandonedCartsValue)} (${summary.abandonedCartsItems} articoli)`
              : "Sincronizzazione..."}
          </p>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-amber-500 to-amber-400" />
        </article>

        <article className="relative overflow-hidden rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Fatturato &amp; Contatti
            </p>
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-emerald-50 text-emerald-700">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-ink">
            {summary ? formatPrice(summary.totalRevenue) : "—"}
          </p>
          <p className="mt-2 text-xs text-graphite">
            {summary
              ? `${summary.onlinePurchases + summary.storeSalesCount} vendite · ${summary.whatsappClicks} WA · ${summary.appointmentsCount} appunt.`
              : "Sincronizzazione..."}
          </p>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-emerald-500 to-emerald-400" />
        </article>
      </div>

      {/* GRAFICO PRINCIPALE A LINEE RECHARTS (stile Creativia ClientMetrics) */}
      <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEAE0] pb-4">
          <div>
            <h3 className="font-serif text-xl font-bold text-ink">
              Andamento Traffico &amp; Visite (Grafico a Linee)
            </h3>
            <p className="mt-0.5 text-xs text-graphite-soft">
              Serie giornaliera continua: utenti unici, sessioni, visualizzazioni pagina e schede prodotto aperte.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowSessions((v) => !v)}
              className={cn(
                "rounded-sm border px-2.5 py-1 font-semibold transition cursor-pointer",
                showSessions
                  ? "border-[#012236] bg-[#012236]/5 text-[#012236]"
                  : "border-[#E5E0D5] text-graphite-soft opacity-60",
              )}
            >
              Sessioni
            </button>
            <button
              type="button"
              onClick={() => setShowPageViews((v) => !v)}
              className={cn(
                "rounded-sm border px-2.5 py-1 font-semibold transition cursor-pointer",
                showPageViews
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                  : "border-[#E5E0D5] text-graphite-soft opacity-60",
              )}
            >
              Pagine Viste
            </button>
            <button
              type="button"
              onClick={() => setShowProductViews((v) => !v)}
              className={cn(
                "rounded-sm border px-2.5 py-1 font-semibold transition cursor-pointer",
                showProductViews
                  ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                  : "border-[#E5E0D5] text-graphite-soft opacity-60",
              )}
            >
              Schede Prodotto
            </button>
          </div>
        </div>

        <div className="mt-5 h-[340px] w-full min-w-0">
          {data && data.dailySeries.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={data.dailySeries}
                margin={{ top: 12, right: 20, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE0" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#4E423E", fontSize: 12, fontWeight: 600 }}
                  dy={8}
                />
                <YAxis
                  yAxisId="left"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#4E423E", fontSize: 12 }}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#6B7280", fontSize: 12 }}
                  allowDecimals={false}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0]?.payload;
                    return (
                      <div className="rounded-xl border border-[#E5E0D5] bg-white p-3.5 text-xs shadow-xl">
                        <p className="border-b border-[#EFEAE0] pb-1.5 font-serif text-sm font-bold text-ink">
                          Giorno {label} ({row?.date})
                        </p>
                        <div className="mt-2 space-y-1">
                          <p className="flex items-center justify-between gap-6 text-[#9A7D43]">
                            <span>Visitatori Unici:</span>
                            <strong className="font-mono text-ink">{row?.visitors ?? 0}</strong>
                          </p>
                          <p className="flex items-center justify-between gap-6 text-[#012236]">
                            <span>Sessioni Totali:</span>
                            <strong className="font-mono text-ink">{row?.sessions ?? 0}</strong>
                          </p>
                          <p className="flex items-center justify-between gap-6 text-emerald-700">
                            <span>Visualizzazioni Pagina:</span>
                            <strong className="font-mono text-ink">{row?.pageViews ?? 0}</strong>
                          </p>
                          <p className="flex items-center justify-between gap-6 text-indigo-700">
                            <span>Schede Prodotto Viste:</span>
                            <strong className="font-mono text-ink">{row?.productViews ?? 0}</strong>
                          </p>
                          <p className="flex items-center justify-between gap-6 text-amber-700">
                            <span>Aggiunte al Carrello:</span>
                            <strong className="font-mono text-ink">{row?.addToCart ?? 0}</strong>
                          </p>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ paddingTop: "12px" }} />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="visitors"
                  name="Visitatori Unici"
                  stroke="#C5A059"
                  strokeWidth={3.5}
                  dot={{ r: 4, fill: "#C5A059", strokeWidth: 2, stroke: "#FFFFFF" }}
                  activeDot={{ r: 7 }}
                />
                {showSessions ? (
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="sessions"
                    name="Sessioni"
                    stroke="#012236"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: "#012236" }}
                    activeDot={{ r: 6 }}
                  />
                ) : null}
                {showPageViews ? (
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="pageViews"
                    name="Pagine Viste"
                    stroke="#059669"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: "#059669" }}
                    activeDot={{ r: 6 }}
                  />
                ) : null}
                {showProductViews ? (
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="productViews"
                    name="Schede Prodotto"
                    stroke="#4F46E5"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={{ r: 3, fill: "#4F46E5" }}
                    activeDot={{ r: 5 }}
                  />
                ) : null}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center rounded-sm border border-dashed border-[#E5E0D5] bg-[#FAF9F6] text-xs text-graphite-soft">
              Caricamento andamento visite...
            </div>
          )}
        </div>
      </section>

      {/* Funnel E-Commerce + Canali di Traffico + Dispositivi & GDPR */}
      <div className="grid gap-6 xl:grid-cols-3">
        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] pb-3">
            <div>
              <h3 className="font-serif text-lg font-semibold text-ink">
                Funnel E-Commerce
              </h3>
              <p className="text-xs text-graphite-soft">Dalla visita all&apos;acquisto</p>
            </div>
            {summary ? (
              <span className="rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1 text-[0.68rem] font-semibold text-amber-800">
                Abbandono: {summary.cartAbandonmentRate}%
              </span>
            ) : null}
          </div>

          <div className="mt-4 space-y-3">
            {[
              {
                label: "1. Visitatori Unici Sito",
                count: funnel?.visitors ?? 0,
                rate: "100%",
                color: "bg-[#012236]",
              },
              {
                label: "2. Apertura Scheda Prodotto",
                count: funnel?.productVisitors ?? 0,
                rate: `${funnel?.pdpRate ?? 0}%`,
                color: "bg-[#1b4965]",
              },
              {
                label: "3. Aggiunta al Carrello",
                count: funnel?.cartVisitors ?? 0,
                rate: `${funnel?.cartRate ?? 0}%`,
                color: "bg-[#C5A059]",
              },
              {
                label: "4. Avvio Checkout",
                count: funnel?.checkoutVisitors ?? 0,
                rate: `${funnel?.checkoutRate ?? 0}%`,
                color: "bg-[#9A7D43]",
              },
              {
                label: "5. Ordini Completati",
                count: funnel?.buyers ?? 0,
                rate: `${summary?.conversionRate ?? 0}%`,
                color: "bg-emerald-600",
              },
            ].map((step) => {
              const widthPct =
                step.count > 0 ? Math.max(5, Math.min(100, Math.round((step.count / funnelMax) * 100))) : 0;
              return (
                <div key={step.label} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">{step.label}</span>
                    <span className="text-graphite">
                      <strong className="text-ink">{step.count}</strong> · {step.rate}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3EFE6]">
                    <div
                      className={cn("h-full rounded-full", step.color)}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#EFEAE0] pt-3 text-center text-xs">
            <div className="rounded-sm bg-[#F8F7F4] p-2">
              <p className="flex items-center justify-center gap-1 text-[0.65rem] text-graphite-soft">
                <MessageSquare className="h-3 w-3 text-[#128C7E]" /> WhatsApp
              </p>
              <p className="mt-0.5 font-serif text-base font-bold text-ink">{summary?.whatsappClicks ?? 0}</p>
            </div>
            <div className="rounded-sm bg-[#F8F7F4] p-2">
              <p className="flex items-center justify-center gap-1 text-[0.65rem] text-graphite-soft">
                <Phone className="h-3 w-3 text-[#C5A059]" /> Chiamate
              </p>
              <p className="mt-0.5 font-serif text-base font-bold text-ink">{summary?.phoneClicks ?? 0}</p>
            </div>
            <div className="rounded-sm bg-[#F8F7F4] p-2">
              <p className="flex items-center justify-center gap-1 text-[0.65rem] text-graphite-soft">
                <ShoppingBag className="h-3 w-3 text-[#012236]" /> Appuntam.
              </p>
              <p className="mt-0.5 font-serif text-base font-bold text-ink">{summary?.appointmentsCount ?? 0}</p>
            </div>
          </div>
        </section>

        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="border-b border-[#EFEAE0] pb-3">
            <h3 className="flex items-center gap-2 font-serif text-lg font-semibold text-ink">
              <Globe className="h-4 w-4 text-[#C5A059]" />
              Canali di Provenienza
            </h3>
            <p className="text-xs text-graphite-soft">Sorgenti di traffico reale (sessioni e utenti)</p>
          </div>
          <div className="mt-4 space-y-3">
            {data && data.channels.length > 0 ? (
              data.channels.map((ch) => (
                <div key={ch.key} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{ch.label}</span>
                    <span className="text-graphite">
                      <strong>{ch.events}</strong> sess · {ch.visitors} utenti ({ch.percentage}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3EFE6]">
                    <div
                      className="h-full rounded-full bg-[#C5A059]"
                      style={{ width: `${Math.max(4, ch.percentage)}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="py-6 text-xs text-graphite-soft">Nessun dato canale nel periodo selezionato.</p>
            )}
          </div>
        </section>

        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="border-b border-[#EFEAE0] pb-3">
            <h3 className="flex items-center gap-2 font-serif text-lg font-semibold text-ink">
              <ShieldCheck className="h-4 w-4 text-[#C5A059]" />
              Dispositivi &amp; Tracking
            </h3>
            <p className="text-xs text-graphite-soft">Ripartizione dispositivi e stato tag/consensi GDPR</p>
          </div>
          <div className="mt-4 space-y-2.5">
            {(data?.devices || []).map((d) => {
              const Icon =
                d.key === "mobile"
                  ? Smartphone
                  : d.key === "tablet"
                    ? Tablet
                    : Laptop;
              return (
                <div
                  key={d.key}
                  className="flex items-center justify-between rounded-sm border border-[#EFEAE0] bg-[#FAF9F6] px-3 py-2 text-xs"
                >
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <Icon className="h-4 w-4 text-[#C5A059]" />
                    {d.label}
                  </span>
                  <span className="text-graphite">
                    <strong className="text-ink">{d.visitors}</strong> utenti ({d.percentage}%)
                  </span>
                </div>
              );
            })}

            <div className="mt-3 space-y-1.5 border-t border-[#EFEAE0] pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-graphite">Consensi GDPR nel periodo</span>
                <strong className="text-ink">{summary?.totalConsents ?? 0}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-graphite">Accettazione Analytics / Marketing</span>
                <strong className="text-ink">
                  {summary?.analyticsConsentRate ?? 0}% / {summary?.marketingConsentRate ?? 0}%
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-2">
              <span className="inline-flex items-center gap-1 rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[0.65rem] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" /> Telemetria Server-Side
              </span>
              <span className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-[#FAF9F6] px-2 py-0.5 text-[0.65rem] font-semibold text-graphite">
                Raw 14gg · DB 90gg · R2 Cifrato
              </span>
              {data?.trackingStatus.ga4Synced || data?.trackingStatus.ga4Configured ? (
                <span className="inline-flex items-center gap-1 rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[0.65rem] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> GA4 Connesso
                </span>
              ) : null}
              {data?.trackingStatus.gtmConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[0.65rem] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> GTM Attivo
                </span>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      {/* TABELLA ANALITICA INTERATTIVA MULTI-VISTA (stile Creativia ClientsTableView) */}
      <section className="overflow-hidden rounded-sm border border-[#E5E0D5] bg-white">
        <div className="flex flex-col gap-3 border-b border-[#E5E0D5] bg-[#FAF9F6] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "pages", label: `Pagine più Visitate (${data?.topPages.length ?? 0})` },
                { id: "products", label: `Prodotti più Visti (${data?.topProducts.length ?? 0})` },
                { id: "brands", label: `Maison / Brand (${data?.topBrands.length ?? 0})` },
                { id: "daily", label: `Dettaglio Giornaliero (${data?.dailySeries.length ?? 0})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setDetailTab(t.id);
                  setTableSearch("");
                }}
                className={cn(
                  "rounded-sm border px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                  detailTab === t.id
                    ? "border-[#012236] bg-[#012236] text-[#C5A059]"
                    : "border-[#E5E0D5] bg-white text-graphite hover:border-[#C5A059]",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {detailTab !== "daily" ? (
              <div className="relative flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                <input
                  type="search"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Filtra tabella..."
                  className="h-8 w-full rounded-sm border border-[#E5E0D5] bg-white pl-8 pr-3 text-xs text-ink placeholder:text-graphite-soft focus:border-[#C5A059] focus:outline-none sm:w-52"
                />
              </div>
            ) : null}
            <button
              type="button"
              onClick={toggleSort}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs font-semibold text-ink hover:border-[#C5A059] cursor-pointer"
            >
              {sortDir === "desc" ? (
                <ArrowDown className="h-3.5 w-3.5 text-[#C5A059]" />
              ) : (
                <ArrowUp className="h-3.5 w-3.5 text-[#C5A059]" />
              )}
              {sortDir === "desc" ? "Decrescente" : "Crescente"}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {detailTab === "pages" ? (
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                <tr>
                  <th className="w-[52%] px-5 py-3 font-semibold">Percorso Pagina</th>
                  <th className="w-[24%] px-4 py-3 font-semibold">Incidenza</th>
                  <th className="w-[12%] px-4 py-3 text-right font-semibold">Utenti Unici</th>
                  <th className="w-[12%] px-5 py-3 text-right font-semibold">
                    <span className="inline-flex items-center gap-1">
                      Visite <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {filteredPages.map((pg) => {
                  const pct = Math.max(4, Math.round((pg.views / maxPageViews) * 100));
                  return (
                    <tr key={pg.path} className="hover:bg-[#FAF9F6]">
                      <td className="truncate px-5 py-3 font-mono text-[0.75rem] font-medium text-ink" title={pg.path}>
                        {pg.path}
                      </td>
                      <td className="px-4 py-3">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3EFE6]">
                          <div className="h-full rounded-full bg-[#C5A059]" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-graphite">{pg.uniqueVisitors}</td>
                      <td className="px-5 py-3 text-right font-mono font-bold text-ink">{pg.views}</td>
                    </tr>
                  );
                })}
                {filteredPages.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-graphite-soft">
                      Nessuna pagina trovata per questo filtro.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : null}

          {detailTab === "products" ? (
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                <tr>
                  <th className="w-[50%] px-5 py-3 font-semibold">Prodotto</th>
                  <th className="w-[20%] px-4 py-3 font-semibold">Brand / Origine</th>
                  <th className="w-[15%] px-4 py-3 text-right font-semibold">Visite Scheda</th>
                  <th className="w-[15%] px-5 py-3 text-right font-semibold">Aggiunte Carrello</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {filteredProducts.map((p) => (
                  <tr key={p.sku} className="hover:bg-[#FAF9F6]">
                    <td className="px-5 py-3">
                      <p className="truncate font-semibold text-ink" title={p.name}>{p.name}</p>
                      <p className="truncate font-mono text-[0.68rem] text-graphite-soft">Cod. {p.sku}</p>
                    </td>
                    <td className="truncate px-4 py-3 text-graphite">{p.brand}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-ink">{p.views}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold text-[#9A7D43]">{p.addToCart}</td>
                  </tr>
                ))}
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-graphite-soft">
                      Nessun prodotto trovato per questo filtro.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : null}

          {detailTab === "brands" ? (
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                <tr>
                  <th className="w-[60%] px-5 py-3 font-semibold">Maison / Brand</th>
                  <th className="w-[20%] px-4 py-3 text-right font-semibold">Visite</th>
                  <th className="w-[20%] px-5 py-3 text-right font-semibold">Carrelli</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {filteredBrands.map((b) => (
                  <tr key={b.brand} className="hover:bg-[#FAF9F6]">
                    <td className="px-5 py-3 font-semibold text-ink">{b.brand}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-ink">{b.views}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold text-[#9A7D43]">{b.addToCart}</td>
                  </tr>
                ))}
                {filteredBrands.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-graphite-soft">
                      Nessuna Maison trovata per questo filtro.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : null}

          {detailTab === "daily" ? (
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                <tr>
                  <th className="w-[20%] px-5 py-3 font-semibold">Data</th>
                  <th className="w-[16%] px-4 py-3 text-right font-semibold">Visitatori Unici</th>
                  <th className="w-[16%] px-4 py-3 text-right font-semibold">Sessioni</th>
                  <th className="w-[16%] px-4 py-3 text-right font-semibold">Pagine Viste</th>
                  <th className="w-[16%] px-4 py-3 text-right font-semibold">Schede Prodotto</th>
                  <th className="w-[16%] px-5 py-3 text-right font-semibold">Add-to-Cart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {filteredDaily.map((day) => (
                  <tr key={day.date} className="hover:bg-[#FAF9F6]">
                    <td className="px-5 py-3 font-semibold text-ink">
                      {day.label} <span className="font-mono text-[0.68rem] text-graphite-soft">({day.date})</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#9A7D43]">{day.visitors}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-ink">{day.sessions}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{day.pageViews}</td>
                    <td className="px-4 py-3 text-right font-mono text-indigo-700">{day.productViews}</td>
                    <td className="px-5 py-3 text-right font-mono text-amber-700">{day.addToCart}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      </section>

      {/* Tabella Reale Carrelli Abbandonati / Da Recuperare */}
      <section className="overflow-hidden rounded-sm border border-[#E5E0D5] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] px-5 py-4">
          <div>
            <h3 className="font-serif text-lg font-semibold text-ink">
              Carrelli Reali da Recuperare
            </h3>
            <p className="text-xs text-graphite-soft">
              Sessioni reali di clienti sullo store con articoli aggiunti al carrello (rimossi tutti i test).
            </p>
          </div>
          <span className="rounded-sm bg-[#F8F7F4] px-3 py-1 text-xs font-semibold text-ink">
            {data?.abandonedCarts.length ?? 0} carrelli attivi ·{" "}
            {formatPrice(summary?.abandonedCartsValue ?? 0)}
          </span>
        </div>

        {data && data.abandonedCarts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                <tr>
                  <th className="px-4 py-3 font-semibold">Data Attività</th>
                  <th className="px-4 py-3 font-semibold">Visitatore / Contatto</th>
                  <th className="px-4 py-3 font-semibold">Articoli nel Carrello</th>
                  <th className="px-4 py-3 font-semibold text-right">Valore</th>
                  <th className="px-4 py-3 font-semibold text-right">Azione</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {data.abandonedCarts.map((cart) => {
                  const itemsSummary = cart.items
                    .map((i) => `${i.name}${i.variantLabel ? ` (${i.variantLabel})` : ""} ×${i.quantity}`)
                    .join(", ");
                  return (
                    <tr key={cart.id} className="align-top hover:bg-[#FAF9F6]">
                      <td className="whitespace-nowrap px-4 py-3 text-graphite">
                        {formatShortDate(cart.lastActivityAt)}
                      </td>
                      <td className="px-4 py-3">
                        {cart.email || cart.phone ? (
                          <div className="space-y-0.5">
                            {cart.email ? <p className="font-semibold text-ink">{cart.email}</p> : null}
                            {cart.phone ? <p className="text-graphite">{cart.phone}</p> : null}
                          </div>
                        ) : (
                          <div>
                            <span className="inline-flex rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2 py-0.5 text-[0.65rem] font-medium text-graphite">
                              Visitatore anonimo
                            </span>
                            <p className="mt-1 font-mono text-[0.65rem] text-graphite-soft">
                              {cart.visitorId.slice(0, 18)}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="max-w-md px-4 py-3 text-ink">
                        {cart.items.length > 0 ? (
                          <ul className="space-y-1">
                            {cart.items.map((item, idx) => (
                              <li key={`${cart.id}-${idx}`}>
                                <span className="font-medium">{item.name}</span>
                                {item.variantLabel ? (
                                  <span className="text-graphite-soft"> · {item.variantLabel}</span>
                                ) : null}
                                <span className="text-graphite-soft">
                                  {" "}
                                  × {item.quantity} ({formatPrice(item.price)})
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-graphite-soft">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-serif text-sm font-bold text-ink">
                        {formatPrice(cart.subtotal)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {cart.phone ? (
                          <a
                            href={waPhoneUrl(cart.phone, itemsSummary)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-sm bg-[#128C7E] px-2.5 py-1.5 text-[0.68rem] font-semibold text-white hover:bg-[#0E6F64]"
                          >
                            <MessageSquare className="h-3 w-3" />
                            Recupera WA
                          </a>
                        ) : (
                          <span className="text-[0.68rem] text-graphite-soft">
                            Nessun recapito inserito
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-10 text-center text-xs text-graphite-soft">
            Nessun carrello abbandonato attivo al momento.
          </p>
        )}
      </section>

      {/* ================================================================
          SALUTE DATABASE SUPABASE (HOT 90 GG) & ARCHIVIO FREDDO CLOUDFLARE R2
          ================================================================ */}
      <section className="rounded-sm border border-[#E5E0D5] bg-white shadow-[0_14px_38px_-34px_rgba(10,10,10,0.45)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] bg-[#012236] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-[#C5A059] text-[#012236]">
              <Database className="h-4 w-4" />
            </span>
            <div>
              <h3 className="font-serif text-base font-semibold text-white">
                Salute Database Supabase &amp; Archivio Storico Cloudflare R2
              </h3>
              <p className="text-[0.7rem] text-white/75">
                Eventi grezzi {archiveStatus?.policy.rawAnalyticsRetentionDays ?? 14} gg · Dati caldi su Supabase{" "}
                {archiveStatus?.policy.hotRetentionDays ?? 90} gg · Oltre 90 gg cristallizzato e cifrato AES-256-GCM su Cloudflare R2 · Paginazione &gt;1.000 righe attiva
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={archiveActionLoading !== null}
              onClick={() => handleRunArchiveAction("snapshot_current")}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[#C5A059]/60 bg-white/10 px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-[#E6CD96] hover:bg-white/20 disabled:opacity-50"
            >
              {archiveActionLoading === "snapshot" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <HardDrive className="h-3.5 w-3.5" />
              )}
              Cristallizza Snapshot su R2
            </button>
            <button
              type="button"
              disabled={archiveActionLoading !== null}
              onClick={() => handleRunArchiveAction("run_now")}
              className="inline-flex items-center gap-1.5 rounded-sm bg-[#C5A059] px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-[#012236] hover:bg-[#d8b672] disabled:opacity-50"
            >
              {archiveActionLoading === "rotate" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Esegui Rotazione &gt;90gg
            </button>
          </div>
        </div>

        {archiveMessage && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-5 py-2.5 text-xs font-medium text-emerald-800">
            {archiveMessage}
          </div>
        )}

        <div className="p-5 space-y-5">
          {archiveStatus && (
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 lg:grid-cols-9">
              {[
                { label: "Eventi Raw", val: archiveStatus.hotCounts.analyticsEvents },
                { label: "Rollup Giorni", val: archiveStatus.hotCounts.analyticsDailyRollups },
                { label: "Snapshot GA4", val: archiveStatus.hotCounts.ga4Snapshots },
                { label: "Scatola Nera", val: archiveStatus.hotCounts.auditLog },
                { label: "Carrelli Abb.", val: archiveStatus.hotCounts.abandonedCarts },
                { label: "Consensi GDPR", val: archiveStatus.hotCounts.cookieConsents },
                { label: "Movim. Stock", val: archiveStatus.hotCounts.inventoryTransactions },
                { label: "Fatture SDI", val: archiveStatus.hotCounts.sdiDocuments },
                { label: "Prodotti", val: archiveStatus.hotCounts.products },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-sm border border-[#E5E0D5] bg-[#FAF8F4] px-3 py-2"
                >
                  <span className="block text-[0.6rem] font-bold uppercase tracking-wider text-graphite-soft">
                    {stat.label}
                  </span>
                  <strong className="font-mono text-base text-ink">{stat.val ?? 0}</strong>
                </div>
              ))}
            </div>
          )}

          {archiveStatus && archiveStatus.archives.length > 0 ? (
            <div className="overflow-x-auto rounded-sm border border-[#E5E0D5]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E0D5] bg-[#F8F7F4] text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  <tr>
                    <th className="px-4 py-2.5">Dataset</th>
                    <th className="px-4 py-2.5">Periodo</th>
                    <th className="px-4 py-2.5 text-right">Righe</th>
                    <th className="px-4 py-2.5 text-right">Dim. Cifrata R2</th>
                    <th className="px-4 py-2.5">Stato</th>
                    <th className="px-4 py-2.5 text-right">Download Decifrato</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0ECE3]">
                  {archiveStatus.archives.map((arch) => (
                    <tr key={arch.id} className="hover:bg-[#FAF8F4]">
                      <td className="px-4 py-2.5 font-mono font-semibold text-ink">
                        <span className="inline-flex items-center gap-1.5">
                          <Archive className="h-3.5 w-3.5 text-[#C5A059]" />
                          {arch.dataset}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-ink">{arch.period_key}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{arch.row_count}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-graphite">
                        {Math.max(1, Math.round(arch.compressed_bytes / 1024))} KB
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-[0.6rem] font-bold uppercase",
                            arch.pruned_at
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-amber-50 text-amber-800 border border-amber-200",
                          )}
                        >
                          {arch.pruned_at ? "Archiviato & Potato >90gg" : "Snapshot Sicurezza R2"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleViewArchive(arch)}
                            className="inline-flex items-center gap-1 rounded-sm bg-[#012236] px-2.5 py-1 text-[0.65rem] font-semibold text-[#C5A059] hover:bg-[#023351]"
                          >
                            <Eye className="h-3 w-3" />
                            Visualizza
                          </button>
                          <a
                            href={`/api/admin/archives?download=${arch.id}`}
                            className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.65rem] font-semibold text-ink hover:border-[#C5A059]"
                          >
                            <Download className="h-3 w-3 text-[#C5A059]" />
                            Scarica JSON
                          </a>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-sm border border-dashed border-[#E5E0D5] bg-[#FAF8F4] px-4 py-4 text-xs text-graphite-soft">
              Nessun pacchetto ancora su R2: tutti i record attuali hanno meno di 90 giorni. Puoi già generare uno <strong>Snapshot di Sicurezza su R2</strong> con il bottone in alto o attendere la rotazione automatica notturna.
            </p>
          )}
        </div>
      </section>

      {/* Modale Visualizzatore Archivio Decifrato R2 & Scatola Nera */}
      {archiveViewer && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Chiudi visualizzatore archivio R2"
            onClick={() => setArchiveViewer(null)}
            className="absolute inset-0 bg-ink/60 backdrop-blur-sm"
          />
          <div className="relative flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-sm border border-[#E5E0D5] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E0D5] bg-[#012236] px-5 py-3.5 text-white">
              <div>
                <h4 className="font-serif text-base font-semibold text-white">
                  Archivio Decifrato Cloudflare R2 · {archiveViewer.title}
                </h4>
                <p className="text-[0.68rem] text-white/75">
                  Contenuto integrale cifrato AES-256-GCM recuperato al volo da Cloudflare R2
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArchiveViewer(null)}
                className="grid h-8 w-8 place-items-center rounded-sm border border-white/20 text-white hover:border-[#C5A059] hover:text-[#C5A059]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {archiveViewer.loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-graphite">
                  <Loader2 className="h-5 w-5 animate-spin text-[#C5A059]" />
                  <span>Decifratura archivio da Cloudflare R2 in corso…</span>
                </div>
              ) : archiveViewer.error ? (
                <p className="rounded-sm border border-red-200 bg-red-50 p-4 text-red-700">
                  {archiveViewer.error}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-graphite">
                      Totale record nel pacchetto: <strong>{archiveViewer.rows.length}</strong>
                    </span>
                    <input
                      type="text"
                      value={archiveViewerSearch}
                      onChange={(e) => setArchiveViewerSearch(e.target.value)}
                      placeholder="Filtra record (nome, SKU, azione, categoria, data)…"
                      className="h-8 w-72 rounded-sm border border-[#E5E0D5] px-2.5 text-xs text-ink"
                    />
                  </div>

                  {archiveViewer.dataset === "audit_log" ? (
                    <div className="overflow-x-auto rounded-sm border border-[#E5E0D5]">
                      <table className="w-full text-left text-[0.72rem]">
                        <thead className="border-b border-[#E5E0D5] bg-[#F8F7F4] text-[0.6rem] font-bold uppercase text-graphite-soft">
                          <tr>
                            <th className="px-3 py-2">Data/Ora</th>
                            <th className="px-3 py-2">Categoria</th>
                            <th className="px-3 py-2">Azione</th>
                            <th className="px-3 py-2">Operatore</th>
                            <th className="px-3 py-2">Dettagli</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0ECE3]">
                          {archiveViewer.rows
                            .filter((r) =>
                              !archiveViewerSearch.trim()
                                ? true
                                : JSON.stringify(r)
                                    .toLowerCase()
                                    .includes(archiveViewerSearch.trim().toLowerCase()),
                            )
                            .slice(0, 200)
                            .map((r, i) => (
                              <tr key={r.id || i} className="hover:bg-[#FAF8F4]">
                                <td className="px-3 py-2 font-mono whitespace-nowrap">
                                  {String(r.created_at || "").replace("T", " ").slice(0, 19)}
                                </td>
                                <td className="px-3 py-2 font-bold">{r.category}</td>
                                <td className="px-3 py-2 font-mono">{r.action}</td>
                                <td className="px-3 py-2">{r.operator}</td>
                                <td className="px-3 py-2 font-mono text-[0.64rem] text-graphite max-w-md truncate">
                                  {JSON.stringify(r.details || {})}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  ) : archiveViewer.dataset === "abandoned_carts" ? (
                    <div className="overflow-x-auto rounded-sm border border-[#E5E0D5]">
                      <table className="w-full text-left text-[0.72rem]">
                        <thead className="border-b border-[#E5E0D5] bg-[#F8F7F4] text-[0.6rem] font-bold uppercase text-graphite-soft">
                          <tr>
                            <th className="px-3 py-2">Ultima Attività</th>
                            <th className="px-3 py-2">Contatto</th>
                            <th className="px-3 py-2">Articoli</th>
                            <th className="px-3 py-2 text-right">Totale</th>
                            <th className="px-3 py-2">Stato</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0ECE3]">
                          {archiveViewer.rows
                            .filter((r) =>
                              !archiveViewerSearch.trim()
                                ? true
                                : JSON.stringify(r)
                                    .toLowerCase()
                                    .includes(archiveViewerSearch.trim().toLowerCase()),
                            )
                            .slice(0, 200)
                            .map((c, i) => (
                              <tr key={c.id || i} className="hover:bg-[#FAF8F4]">
                                <td className="px-3 py-2 font-mono whitespace-nowrap">
                                  {String(c.last_activity_at || c.created_at || "").slice(0, 16).replace("T", " ")}
                                </td>
                                <td className="px-3 py-2">
                                  {c.phone || c.email || String(c.visitor_id || "").slice(0, 14)}
                                </td>
                                <td className="px-3 py-2">
                                  {(Array.isArray(c.items) ? c.items : [])
                                    .map((it: any) => `${it?.product?.name || it?.name || "Articolo"} ×${it?.quantity || 1}`)
                                    .join(", ") || "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold">
                                  {formatPrice(Number(c.subtotal || 0))}
                                </td>
                                <td className="px-3 py-2 font-mono uppercase">{c.status}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  ) : archiveViewer.dataset === "analytics_monthly" ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        {[
                          { label: "Visitatori", val: archiveViewer.summary?.visitors ?? 0 },
                          { label: "Sessioni", val: archiveViewer.summary?.sessions ?? 0 },
                          { label: "Pagine Viste", val: archiveViewer.summary?.pageViews ?? 0 },
                          { label: "Viste Prodotto", val: archiveViewer.summary?.productViews ?? 0 },
                          { label: "Add to Cart", val: archiveViewer.summary?.addToCart ?? 0 },
                        ].map((k) => (
                          <div key={k.label} className="rounded-sm border border-[#E5E0D5] bg-[#FAF8F4] p-3">
                            <span className="block text-[0.6rem] uppercase text-graphite-soft">{k.label}</span>
                            <strong className="font-mono text-base text-ink">{k.val}</strong>
                          </div>
                        ))}
                      </div>
                      <pre className="max-h-80 overflow-auto rounded-sm border border-[#E5E0D5] bg-[#012236] p-3 font-mono text-[0.68rem] text-[#E6CD96]">
                        {JSON.stringify(
                          {
                            summary: archiveViewer.summary,
                            rows: archiveViewer.rows.slice(0, 60),
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </div>
                  ) : (
                    <pre className="max-h-96 overflow-auto rounded-sm border border-[#E5E0D5] bg-[#012236] p-3 font-mono text-[0.68rem] text-[#E6CD96]">
                      {JSON.stringify(
                        archiveViewer.rows
                          .filter((r) =>
                            !archiveViewerSearch.trim()
                              ? true
                              : JSON.stringify(r)
                                  .toLowerCase()
                                  .includes(archiveViewerSearch.trim().toLowerCase()),
                          )
                          .slice(0, 150),
                        null,
                        2,
                      )}
                    </pre>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
