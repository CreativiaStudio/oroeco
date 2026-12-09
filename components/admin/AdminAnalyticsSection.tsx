"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Eye,
  Globe,
  Laptop,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
} from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";

type RangeOption = "launch" | "today" | "7d" | "30d" | "90d" | "all";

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
    ga4Configured: boolean;
    gtmConfigured: boolean;
    metaCapiConfigured: boolean;
  };
}

const RANGE_OPTIONS: { id: RangeOption; label: string }[] = [
  { id: "launch", label: "Dal lancio (7 Dic)" },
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
  const [range, setRange] = useState<RangeOption>("launch");
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    void loadAnalytics(range);
  }, [range, loadAnalytics]);

  const summary = data?.summary;
  const funnel = data?.funnel;
  const maxDailyPv = Math.max(
    1,
    ...(data?.dailySeries || []).map((d) => d.pageViews),
  );
  const funnelMax = Math.max(
    1,
    funnel?.visitors || 0,
    funnel?.productVisitors || 0,
    funnel?.cartVisitors || 0,
  );

  return (
    <div className="space-y-6">
      {/* Header + Filtri periodo */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[0.65rem] font-bold uppercase tracking-[0.22em] text-[#C5A059]">
            <Activity className="h-3.5 w-3.5" />
            Analytics E-Commerce &amp; Comportamento Utenti
          </p>
          <h2 className="mt-1 font-serif text-2xl font-bold text-ink">
            Statistiche &amp; Traffico Live
          </h2>
          <p className="mt-1 text-xs text-graphite">
            Visite sullo store, funnel di conversione, canali di provenienza e carrelli reali da recuperare.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-sm border border-[#E5E0D5] bg-white p-1">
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

      {/* Riquadro trasparenza storico dal lancio 7 Dicembre */}
      {data ? (
        <div className="rounded-sm border border-[#E5E0D5] bg-[#FAF9F6] px-4 py-3.5 text-xs text-graphite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-ink">
                Storico Visitatori Unici da Lunedì 7 Dicembre (via Banner Consensi GDPR):{" "}
                <span className="text-[#9A7D43]">
                  {summary?.consentUniqueVisitors ?? summary?.totalConsents ?? 0} visitatori unici
                </span>
              </p>
              <p className="mt-0.5 text-[0.72rem] text-graphite-soft">
                Il contatore interno delle singole pagine viste (tabella dedicata Supabase) è stato attivato oggi 9 dicembre alle 12:42: le nuove visite appaiono qui in tempo reale, mentre le visualizzazioni di pagina da lunedì 7 a oggi mattina restano consultabili in Google Analytics 4.
              </p>
            </div>
            {data.consentsByDay.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {data.consentsByDay.slice(-5).map((d) => (
                  <span
                    key={d.date}
                    className="rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.68rem] font-semibold text-ink"
                  >
                    {d.label}: <span className="text-[#9A7D43]">{d.uniqueVisitors}</span> visitatori
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* KPI Card Principali */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Visitatori Unici
            </p>
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-[#F8F7F4] text-[#C5A059]">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-ink">
            {summary ? summary.uniqueVisitors.toLocaleString("it-IT") : "—"}
          </p>
          <p className="mt-2 text-xs text-graphite">
            {summary ? `${summary.uniqueSessions} sessioni · ${summary.pagesPerSession} pag/sessione` : "Sincronizzazione..."}
          </p>
        </article>

        <article className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Visualizzazioni Pagina
            </p>
            <span className="grid h-9 w-9 place-items-center rounded-sm bg-[#F8F7F4] text-[#C5A059]">
              <Eye className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-serif text-3xl font-bold text-ink">
            {summary ? summary.pageViews.toLocaleString("it-IT") : "—"}
          </p>
          <p className="mt-2 text-xs text-graphite">
            {summary ? `${summary.productViews} schede prodotto · ${summary.addToCartCount} aggiunte al carrello` : "Sincronizzazione..."}
          </p>
        </article>

        <article className="rounded-sm border border-[#E5E0D5] bg-white p-5">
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
              ? `Valore: ${formatPrice(summary.abandonedCartsValue)} (${summary.abandonedCartsItems} articoli)`
              : "Sincronizzazione..."}
          </p>
        </article>

        <article className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex items-start justify-between">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
              Conversioni &amp; Contatti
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
        </article>
      </div>

      {/* Funnel E-Commerce + Andamento Giornaliero */}
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] pb-3">
            <div>
              <h3 className="font-serif text-lg font-semibold text-ink">
                Funnel E-Commerce
              </h3>
              <p className="text-xs text-graphite-soft">
                Percorso dal primo ingresso fino all&apos;acquisto completato
              </p>
            </div>
            {summary ? (
              <span className="rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1 text-[0.68rem] font-semibold text-amber-800">
                Abbandono carrello: {summary.cartAbandonmentRate}%
              </span>
            ) : null}
          </div>

          <div className="mt-4 space-y-3.5">
            {[
              {
                label: "1. Visitatori Unici sul Sito",
                count: funnel?.visitors ?? 0,
                rate: "100%",
                color: "bg-[#012236]",
              },
              {
                label: "2. Apertura Scheda Prodotto",
                count: funnel?.productVisitors ?? 0,
                rate: `${funnel?.pdpRate ?? 0}% dei visitatori`,
                color: "bg-[#1b4965]",
              },
              {
                label: "3. Aggiunta al Carrello",
                count: funnel?.cartVisitors ?? 0,
                rate: `${funnel?.cartRate ?? 0}% da scheda prodotto`,
                color: "bg-[#C5A059]",
              },
              {
                label: "4. Avvio Checkout",
                count: funnel?.checkoutVisitors ?? 0,
                rate: `${funnel?.checkoutRate ?? 0}% dal carrello`,
                color: "bg-[#9A7D43]",
              },
              {
                label: "5. Ordini Online Completati",
                count: funnel?.buyers ?? 0,
                rate: `${summary?.conversionRate ?? 0}% conversione totale`,
                color: "bg-emerald-600",
              },
            ].map((step) => {
              const widthPct =
                step.count > 0 ? Math.max(4, Math.min(100, Math.round((step.count / funnelMax) * 100))) : 0;
              return (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">{step.label}</span>
                    <span className="text-graphite">
                      <strong className="text-ink">{step.count}</strong> · {step.rate}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F3EFE6]">
                    <div
                      className={cn("h-full rounded-full transition-all duration-300", step.color)}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-[#EFEAE0] pt-4 text-center text-xs">
            <div className="rounded-sm bg-[#F8F7F4] p-2.5">
              <p className="flex items-center justify-center gap-1 text-graphite-soft">
                <MessageSquare className="h-3.5 w-3.5 text-[#128C7E]" />
                WhatsApp
              </p>
              <p className="mt-1 font-serif text-lg font-bold text-ink">
                {summary?.whatsappClicks ?? 0}
              </p>
            </div>
            <div className="rounded-sm bg-[#F8F7F4] p-2.5">
              <p className="flex items-center justify-center gap-1 text-graphite-soft">
                <Phone className="h-3.5 w-3.5 text-[#C5A059]" />
                Chiamate
              </p>
              <p className="mt-1 font-serif text-lg font-bold text-ink">
                {summary?.phoneClicks ?? 0}
              </p>
            </div>
            <div className="rounded-sm bg-[#F8F7F4] p-2.5">
              <p className="flex items-center justify-center gap-1 text-graphite-soft">
                <ShoppingBag className="h-3.5 w-3.5 text-[#012236]" />
                Appuntamenti
              </p>
              <p className="mt-1 font-serif text-lg font-bold text-ink">
                {summary?.appointmentsCount ?? 0}
              </p>
            </div>
          </div>
        </section>

        {/* Grafico giornaliero */}
        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] pb-3">
            <div>
              <h3 className="font-serif text-lg font-semibold text-ink">
                Andamento Giornaliero Visite
              </h3>
              <p className="text-xs text-graphite-soft">
                Visualizzazioni pagina e visitatori unici nel periodo selezionato
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[0.68rem] text-graphite">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#012236]" /> Pag. viste
              <span className="ml-2 h-2.5 w-2.5 rounded-xs bg-[#C5A059]" /> Add-to-cart
            </span>
          </div>

          {data && data.dailySeries.length > 0 ? (
            <div className="mt-5">
              <div className="flex h-44 items-end gap-1 border-b border-[#E5E0D5] pb-1">
                {data.dailySeries.map((day) => {
                  const hPct =
                    day.pageViews > 0
                      ? Math.max(6, Math.round((day.pageViews / maxDailyPv) * 100))
                      : 2;
                  const cartPct =
                    day.addToCart > 0
                      ? Math.max(4, Math.min(100, Math.round((day.addToCart / maxDailyPv) * 100)))
                      : 0;
                  return (
                    <div
                      key={day.date}
                      title={`${day.label}: ${day.visitors} visitatori unici, ${day.pageViews} pag. viste, ${day.addToCart} carrelli`}
                      className="group relative flex h-full flex-1 flex-col items-center justify-end gap-0.5"
                    >
                      {cartPct > 0 ? (
                        <div
                          className="w-full max-w-[14px] rounded-t-xs bg-[#C5A059]"
                          style={{ height: `${cartPct}%` }}
                        />
                      ) : null}
                      <div
                        className={cn(
                          "w-full max-w-[14px] rounded-t-xs transition-colors",
                          day.pageViews > 0
                            ? "bg-[#012236] group-hover:bg-[#1b4965]"
                            : "bg-[#EFEAE0]",
                        )}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between text-[0.65rem] text-graphite-soft">
                <span>{data.dailySeries[0]?.label}</span>
                <span>
                  {data.dailySeries[Math.floor(data.dailySeries.length / 2)]?.label}
                </span>
                <span>{data.dailySeries[data.dailySeries.length - 1]?.label}</span>
              </div>
            </div>
          ) : (
            <p className="py-16 text-center text-xs text-graphite-soft">
              Il contatore visite si popola in tempo reale man mano che gli utenti navigano sullo store.
            </p>
          )}
        </section>
      </div>

      {/* Canali + Dispositivi + Consenso GDPR / Integrazioni */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-ink">
            <Globe className="h-4 w-4 text-[#C5A059]" />
            Canali di Provenienza
          </h3>
          <div className="mt-4 space-y-2.5">
            {data && data.channels.length > 0 ? (
              data.channels.map((ch) => (
                <div key={ch.key} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">{ch.label}</span>
                    <span className="text-graphite">
                      <strong>{ch.visitors}</strong> ({ch.percentage}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F3EFE6]">
                    <div
                      className="h-full rounded-full bg-[#C5A059]"
                      style={{ width: `${Math.max(3, ch.percentage)}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="py-6 text-xs text-graphite-soft">
                Nessun dato canale registrato nel periodo.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-ink">
            <Smartphone className="h-4 w-4 text-[#C5A059]" />
            Dispositivi Utilizzati
          </h3>
          <div className="mt-4 space-y-3">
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
                  className="flex items-center justify-between rounded-sm border border-[#EFEAE0] bg-[#FAF9F6] px-3 py-2.5 text-xs"
                >
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <Icon className="h-4 w-4 text-[#C5A059]" />
                    {d.label}
                  </span>
                  <span className="text-graphite">
                    <strong className="text-ink">{d.visitors}</strong> ({d.percentage}%)
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-ink">
            <ShieldCheck className="h-4 w-4 text-[#C5A059]" />
            Tracking &amp; Consenso GDPR
          </h3>
          <div className="mt-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-sm bg-[#F8F7F4] px-3 py-2">
              <span className="text-graphite">Consensi cookie registrati</span>
              <strong className="text-ink">{summary?.totalConsents ?? 0}</strong>
            </div>
            <div className="flex items-center justify-between rounded-sm bg-[#F8F7F4] px-3 py-2">
              <span className="text-graphite">Accettazione Analytics</span>
              <strong className="text-ink">{summary?.analyticsConsentRate ?? 0}%</strong>
            </div>
            <div className="flex items-center justify-between rounded-sm bg-[#F8F7F4] px-3 py-2">
              <span className="text-graphite">Accettazione Marketing</span>
              <strong className="text-ink">{summary?.marketingConsentRate ?? 0}%</strong>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-2">
              <span className="inline-flex items-center gap-1 rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-1 text-[0.65rem] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" /> Telemetry Interna Attiva
              </span>
              {data?.trackingStatus.gtmConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-1 text-[0.65rem] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> GTM Attivo
                </span>
              ) : null}
              {data?.trackingStatus.ga4Configured ? (
                <span className="inline-flex items-center gap-1 rounded-sm border border-emerald-200 bg-emerald-50 px-2 py-1 text-[0.65rem] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> GA4 Attivo
                </span>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      {/* Top Prodotti, Top Brand, Pagine più viste */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-ink">
            <BarChart3 className="h-4 w-4 text-[#C5A059]" />
            Prodotti più Visti / Nel Carrello
          </h3>
          <div className="mt-3 divide-y divide-[#EFEAE0]">
            {data && data.topProducts.length > 0 ? (
              data.topProducts.map((p) => (
                <div key={p.sku} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{p.name}</p>
                    <p className="truncate text-[0.68rem] text-graphite-soft">
                      {p.brand} · {p.sku}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold text-ink">{p.views} visite</p>
                    <p className="text-[0.68rem] text-[#9A7D43]">{p.addToCart} carrelli</p>
                  </div>
                </div>
              ))
            ) : (
              <p className="py-6 text-xs text-graphite-soft">
                In attesa di nuove aperture schede prodotto sullo store.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <h3 className="font-serif text-base font-semibold text-ink">
            Maison / Brand più Richiesti
          </h3>
          <div className="mt-3 divide-y divide-[#EFEAE0]">
            {data && data.topBrands.length > 0 ? (
              data.topBrands.map((b) => (
                <div key={b.brand} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <span className="font-semibold text-ink">{b.brand}</span>
                  <span className="text-graphite">
                    <strong>{b.views}</strong> viste ·{" "}
                    <span className="text-[#9A7D43]">{b.addToCart} carrelli</span>
                  </span>
                </div>
              ))
            ) : (
              <p className="py-6 text-xs text-graphite-soft">
                In attesa di nuove navigazioni per brand.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-sm border border-[#E5E0D5] bg-white p-5">
          <h3 className="font-serif text-base font-semibold text-ink">
            Pagine più Visitate
          </h3>
          <div className="mt-3 divide-y divide-[#EFEAE0]">
            {data && data.topPages.length > 0 ? (
              data.topPages.map((pg) => (
                <div key={pg.path} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <span className="truncate font-mono text-[0.72rem] text-ink" title={pg.path}>
                    {pg.path}
                  </span>
                  <span className="shrink-0 text-graphite">
                    <strong className="text-ink">{pg.views}</strong> ({pg.uniqueVisitors} unici)
                  </span>
                </div>
              ))
            ) : (
              <p className="py-6 text-xs text-graphite-soft">
                In attesa delle prossime visite sulle pagine pubbliche.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Tabella Reale Carrelli Abbandonati / Da Recuperare */}
      <section className="rounded-sm border border-[#E5E0D5] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] px-5 py-4">
          <div>
            <h3 className="font-serif text-lg font-semibold text-ink">
              Carrelli Reali da Recuperare
            </h3>
            <p className="text-xs text-graphite-soft">
              Solo sessioni effettive registrate sullo store (esclusi ordini conclusi e vecchi dati di test).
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
    </div>
  );
}
