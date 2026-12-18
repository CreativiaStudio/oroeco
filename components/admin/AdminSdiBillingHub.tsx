"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  Code,
  Download,
  FileCheck2,
  FileCode2,
  FilePlus2,
  FileText,
  Globe2,
  Landmark,
  Loader2,
  PackagePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  buildForeignSelfInvoiceXml,
  computeForeignDeadline,
  type ForeignSelfInvoiceDocType,
  type ForeignSelfInvoiceInput,
  validateForeignSelfInvoice,
} from "@/lib/sdiProtocol";
import { cn, formatPrice } from "@/lib/utils";

type HubTab = "registry" | "foreign" | "suppliers" | "archive";
type DirectionFilter = "all" | "inbound" | "outbound" | "self";

export interface SdiDocumentRow {
  id: string;
  source?: string;
  provider_doc_id: number | null;
  direction: "outbound" | "inbound";
  environment: "test" | "prod";
  sdi_identificativo: string | null;
  sdi_nome_file: string | null;
  sdi_status: string;
  sdi_message: string | null;
  doc_type: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  counterparty_name: string | null;
  counterparty_vat: string | null;
  counterparty_country: string | null;
  linked_doc_number: string | null;
  linked_doc_date: string | null;
  attachment_storage_path: string | null;
  attachment_filename: string | null;
  total_amount: number | null;
  staged_to_inventory: boolean;
  created_at: string;
}

export interface SupplierRow {
  id: string;
  danea_code: string | null;
  name: string;
  country_code: string;
  vat_number: string | null;
  fiscal_code: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  province: string | null;
  email: string | null;
  phone: string | null;
  is_foreign: boolean;
  default_td_type: ForeignSelfInvoiceDocType | null;
  default_vat_rate: number;
  regime_fiscale: string | null;
  notes: string | null;
}

export interface FiscalArchiveRow {
  id: string;
  category: string;
  title: string;
  storage_path: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  item_count: number | null;
  year_label: string | null;
  notes: string | null;
  created_at: string;
}

interface NextNumbersInfo {
  year: number;
  nextActiveNumber: string;
  lastActiveNumber: string | null;
  nextRcNumber: string;
  lastRcNumber: string | null;
}

interface ConfigSummary {
  provider: string;
  mode: "test" | "prod";
  codiceDestinatario: string;
  configured: boolean;
  endpoint: string;
}

interface AdminSdiBillingHubProps {
  onStageInboundXml?: (xml: string, label: string) => void;
}

const COUNTRY_BADGES: Record<string, string> = {
  DE: "Germania (UE)",
  ES: "Spagna (UE)",
  CH: "Svizzera (Extra-UE)",
  FR: "Francia (UE)",
  IT: "Italia",
};

const MAX_ARCHIVE_YEAR = Math.max(new Date().getFullYear(), 2026);
const YEAR_OPTIONS = [
  "all",
  ...Array.from({ length: MAX_ARCHIVE_YEAR - 2020 + 1 }, (_, i) => String(MAX_ARCHIVE_YEAR - i)),
];

const EMPTY_FOREIGN_FORM: ForeignSelfInvoiceInput & { isStorno: boolean } = {
  docType: "TD18",
  invoiceNumber: "41/RC",
  invoiceDate: new Date().toISOString().slice(0, 10),
  supplierName: "Villeroy & Boch AG",
  supplierCountry: "DE",
  supplierVat: "137917938",
  supplierAddress: "Saaruferstraße",
  supplierPostalCode: "00000",
  supplierCity: "Mettlach",
  supplierRegime: "RF18",
  linkedInvoiceNumber: "",
  linkedInvoiceDate: new Date().toISOString().slice(0, 10),
  description: "Beni",
  taxableAmount: 0,
  vatRate: 22,
  natura: "",
  allowZeroAmount: false,
  isStorno: false,
};

function formatBytes(bytes: number): string {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function SdiStatusBadge({ status, source }: { status: string; source?: string }) {
  const s = (status || "").toUpperCase();
  const isOk = s === "CONS" || s === "RICE" || s === "ACCE" || s === "DECO" || s === "NONC";
  const isErr = s === "ERRO" || s === "RIFI";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-wider",
        isOk
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : isErr
            ? "border-red-200 bg-red-50 text-red-700"
            : "border-amber-200 bg-amber-50 text-amber-700",
      )}
      title={source === "danea_import" ? "Importato da storico Danea" : "Canale API SDI"}
    >
      {s || "INVI"}
    </span>
  );
}

export function AdminSdiBillingHub({ onStageInboundXml }: AdminSdiBillingHubProps) {
  const [activeTab, setActiveTab] = useState<HubTab>("registry");
  const [config, setConfig] = useState<ConfigSummary | null>(null);
  const [nextNumbers, setNextNumbers] = useState<NextNumbersInfo | null>(null);
  const [stats, setStats] = useState({
    totalAll: 0,
    totalInbound: 0,
    totalSelfInvoices: 0,
    totalOutbound: 0,
  });
  const [documents, setDocuments] = useState<SdiDocumentRow[]>([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [archives, setArchives] = useState<FiscalArchiveRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);

  const [dirFilter, setDirFilter] = useState<DirectionFilter>("all");
  const [yearFilter, setYearFilter] = useState<string>(String(MAX_ARCHIVE_YEAR));
  const [searchQuery, setSearchQuery] = useState("");
  const [pageOffset, setPageOffset] = useState(0);
  const PAGE_LIMIT = 50;

  const [loadingDocs, setLoadingDocs] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [stagingId, setStagingId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // Form Autofattura Estera
  const [foreignForm, setForeignForm] = useState(EMPTY_FOREIGN_FORM);
  const [taxableInput, setTaxableInput] = useState("100.00");
  const [showXmlPreview, setShowXmlPreview] = useState(false);
  const [sendingForeign, setSendingForeign] = useState(false);
  const [foreignPdf, setForeignPdf] = useState<{ filename: string; base64: string } | null>(null);

  // Rubrica Fornitori
  const [supFilter, setSupFilter] = useState<"all" | "foreign" | "italian">("foreign");
  const [supSearch, setSupSearch] = useState("");
  const [newSupOpen, setNewSupOpen] = useState(false);
  const [savingSup, setSavingSup] = useState(false);
  const [newSup, setNewSup] = useState({
    name: "",
    country_code: "ES",
    vat_number: "",
    address: "",
    postal_code: "",
    city: "",
    default_td_type: "TD18" as ForeignSelfInvoiceDocType,
  });

  const loadSdiStatus = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const qs = new URLSearchParams({
        direction: dirFilter,
        year: yearFilter,
        search: searchQuery,
        limit: String(PAGE_LIMIT),
        offset: String(pageOffset),
      });
      const res = await fetch(`/api/sdi/status?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.config) setConfig(data.config);
      if (data.nextNumbers) {
        setNextNumbers(data.nextNumbers);
      }
      if (data.stats) setStats(data.stats);
      if (Array.isArray(data.documents)) setDocuments(data.documents);
      if (typeof data.totalMatched === "number") setTotalMatched(data.totalMatched);
      if (Array.isArray(data.archives)) setArchives(data.archives);
    } catch {
      /* ignore network hiccup */
    } finally {
      setLoadingDocs(false);
    }
  }, [dirFilter, yearFilter, searchQuery, pageOffset]);

  const loadSuppliers = useCallback(async () => {
    try {
      const res = await fetch("/api/sdi/suppliers", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.suppliers)) {
        setSuppliers(data.suppliers);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadSdiStatus();
  }, [loadSdiStatus]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);

  // Aggiorna numero progressivo /RC automatico quando cambia nextNumbers (solo se l'utente non ha già modificato)
  useEffect(() => {
    if (nextNumbers?.nextRcNumber) {
      setForeignForm((prev) =>
        prev.invoiceNumber === "41/RC" || prev.invoiceNumber === EMPTY_FOREIGN_FORM.invoiceNumber
          ? { ...prev, invoiceNumber: nextNumbers.nextRcNumber }
          : prev,
      );
    }
  }, [nextNumbers?.nextRcNumber]);

  const handleSyncSdi = async () => {
    setSyncing(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/sdi/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setBannerMsg({
          tone: "err",
          text: data?.error || "Errore durante la sincronizzazione con Fattura Elettronica API.",
        });
        return;
      }
      setBannerMsg({
        tone: "ok",
        text: `Sincronizzazione ${data.mode === "prod" ? "PRODUZIONE" : "SANDBOX"} completata (${data.syncedCount} documenti aggiornati).`,
      });
      await loadSdiStatus();
    } finally {
      setSyncing(false);
    }
  };

  const handleStageToInventory = async (doc: SdiDocumentRow) => {
    if (!onStageInboundXml) return;
    setStagingId(doc.id);
    setBannerMsg(null);
    try {
      const res = await fetch(`/api/sdi/xml/${doc.id}?json=1`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.xml) {
        setBannerMsg({
          tone: "err",
          text: data?.error || "Impossibile estrarre lo XML per il Compartimento Stagno.",
        });
        return;
      }
      onStageInboundXml(data.xml, `${doc.counterparty_name || "Fornitore"} — ${doc.invoice_number || ""}`);
    } finally {
      setStagingId(null);
    }
  };

  const handleSelectForeignSupplier = (sup: SupplierRow) => {
    const td: ForeignSelfInvoiceDocType =
      sup.default_td_type || (sup.country_code === "CH" ? "TD19" : "TD18");
    setForeignForm((prev) => ({
      ...prev,
      docType: td,
      supplierName: sup.name,
      supplierCountry: sup.country_code || "DE",
      supplierVat: sup.vat_number || (sup.country_code === "CH" ? "E-113.255.366" : ""),
      supplierAddress: sup.address || "",
      supplierPostalCode: sup.postal_code || "00000",
      supplierCity: sup.city || "",
      supplierRegime: sup.regime_fiscale || "RF18",
      vatRate: Number.isFinite(Number(sup.default_vat_rate)) ? Number(sup.default_vat_rate) : 22,
    }));
  };

  const handleRectifySelfInvoice = (doc: SdiDocumentRow) => {
    const td = (["TD16", "TD17", "TD18", "TD19"].includes(String(doc.doc_type))
      ? doc.doc_type
      : "TD18") as ForeignSelfInvoiceDocType;
    const rawTotal = Number(doc.total_amount ?? 0);
    const estNet = rawTotal ? Number((Math.abs(rawTotal) / 1.22).toFixed(2)) : 100;
    const matchedSup = suppliers.find(
      (s) =>
        (doc.counterparty_vat && s.vat_number === doc.counterparty_vat) ||
        (doc.counterparty_name && s.name.toLowerCase() === doc.counterparty_name.toLowerCase()),
    );
    setForeignForm({
      docType: td,
      invoiceNumber: nextNumbers?.nextRcNumber || "41/RC",
      invoiceDate: new Date().toISOString().slice(0, 10),
      supplierName: matchedSup?.name || doc.counterparty_name || "",
      supplierCountry: (matchedSup?.country_code || doc.counterparty_country || "DE").toUpperCase(),
      supplierVat: matchedSup?.vat_number || doc.counterparty_vat || "",
      supplierAddress: matchedSup?.address || "",
      supplierPostalCode: matchedSup?.postal_code || "00000",
      supplierCity: matchedSup?.city || "",
      supplierRegime: matchedSup?.regime_fiscale || "RF18",
      linkedInvoiceNumber: doc.linked_doc_number || doc.invoice_number || "",
      linkedInvoiceDate: doc.linked_doc_date || doc.invoice_date || new Date().toISOString().slice(0, 10),
      description: `Rettifica in diminuzione autofattura ${doc.invoice_number || ""} (Guida AdE v1.9)`,
      taxableAmount: -estNet,
      vatRate: 22,
      natura: "",
      allowZeroAmount: false,
      isStorno: true,
    });
    setTaxableInput(estNet.toFixed(2));
    setActiveTab("foreign");
  };

  const computedForeignInput: ForeignSelfInvoiceInput = useMemo(() => {
    const parsedNum = Number(String(taxableInput).replace(",", "."));
    const absVal = Number.isFinite(parsedNum) ? Math.abs(parsedNum) : 0;
    const signedNet = foreignForm.isStorno ? -absVal : absVal;
    return {
      ...foreignForm,
      taxableAmount: signedNet,
    };
  }, [foreignForm, taxableInput]);

  const foreignValidation = useMemo(
    () => validateForeignSelfInvoice(computedForeignInput),
    [computedForeignInput],
  );

  const foreignDeadline = useMemo(
    () =>
      computeForeignDeadline(
        computedForeignInput.linkedInvoiceDate || computedForeignInput.invoiceDate,
        computedForeignInput.docType,
        computedForeignInput.supplierCountry,
      ),
    [
      computedForeignInput.linkedInvoiceDate,
      computedForeignInput.invoiceDate,
      computedForeignInput.docType,
      computedForeignInput.supplierCountry,
    ],
  );

  const foreignXmlPreview = useMemo(() => {
    if (!showXmlPreview) return "";
    return buildForeignSelfInvoiceXml(computedForeignInput, config?.codiceDestinatario || "5NYCUR5");
  }, [showXmlPreview, computedForeignInput, config?.codiceDestinatario]);

  const handleForeignPdfChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 14 * 1024 * 1024) {
      setBannerMsg({ tone: "err", text: "PDF fornitore troppo grande (massimo 14 MB)." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      setForeignPdf({ filename: file.name, base64: result });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleSubmitForeign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!foreignValidation.isValid) {
      setBannerMsg({
        tone: "err",
        text: Object.values(foreignValidation.errors)[0] || "Compila tutti i campi richiesti.",
      });
      return;
    }
    setSendingForeign(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/sdi/foreign-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...computedForeignInput,
          attachmentBase64: foreignPdf?.base64,
          attachmentFilename: foreignPdf?.filename,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setBannerMsg({
          tone: "err",
          text: data?.error || "Trasmissione autofattura estera non riuscita.",
        });
        return;
      }
      setBannerMsg({
        tone: "ok",
        text: `Autofattura ${computedForeignInput.docType} n. ${computedForeignInput.invoiceNumber} trasmessa in modalità ${data.mode === "prod" ? "PRODUZIONE" : "SANDBOX TEST"} (ID SDI ${data?.providerResponse?.sdi_identificativo || data?.providerResponse?.id}).`,
      });
      setForeignPdf(null);
      await loadSdiStatus();
      setActiveTab("registry");
      setDirFilter("self");
    } finally {
      setSendingForeign(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSup(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/sdi/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newSup),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setBannerMsg({ tone: "err", text: data?.error || "Impossibile salvare fornitore." });
        return;
      }
      setBannerMsg({ tone: "ok", text: `Fornitore "${data.supplier.name}" salvato in rubrica.` });
      setNewSupOpen(false);
      setNewSup({
        name: "",
        country_code: "ES",
        vat_number: "",
        address: "",
        postal_code: "",
        city: "",
        default_td_type: "TD18",
      });
      await loadSuppliers();
    } finally {
      setSavingSup(false);
    }
  };

  const foreignSuppliers = useMemo(
    () => suppliers.filter((s) => s.is_foreign),
    [suppliers],
  );

  const filteredSuppliers = useMemo(() => {
    const q = supSearch.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (supFilter === "foreign" && !s.is_foreign) return false;
      if (supFilter === "italian" && s.is_foreign) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.vat_number || "").toLowerCase().includes(q) ||
        (s.country_code || "").toLowerCase().includes(q) ||
        (s.city || "").toLowerCase().includes(q)
      );
    });
  }, [suppliers, supFilter, supSearch]);

  const delegaArchive = useMemo(
    () => archives.find((a) => a.category === "delega_conservazione") || null,
    [archives],
  );

  const netVal = computedForeignInput.taxableAmount;
  const vatVal = Number(((netVal * computedForeignInput.vatRate) / 100).toFixed(2));
  const totalVal = Number((netVal + vatVal).toFixed(2));

  return (
    <section className="rounded-sm border border-[#E5E0D5] bg-white shadow-[0_18px_44px_-38px_rgba(10,10,10,0.55)]">
      {/* Header Hub SDI */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D5] bg-[#012236] px-5 py-4 text-white">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-sm bg-[#C5A059] text-[#012236]">
            <Landmark className="h-5 w-5" strokeWidth={2} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-lg font-semibold text-white">
                Centrale Fatturazione Elettronica SDI &amp; Esteri
              </h2>
              <span className="rounded-full border border-[#C5A059]/40 bg-[#C5A059]/15 px-2.5 py-0.5 font-mono text-[0.62rem] font-bold tracking-wider text-[#E6CD96]">
                SDI {config?.codiceDestinatario || "5NYCUR5"}
              </span>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[0.6rem] font-bold uppercase tracking-wider",
                  config?.mode === "prod"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/40"
                    : "bg-amber-500/20 text-amber-200 border border-amber-400/40",
                )}
              >
                {config?.mode === "prod" ? "Produzione Attiva" : "Sandbox Test"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-white/75">
              Prossima Fattura {nextNumbers?.year || 2026}:{" "}
              <strong className="font-mono text-[#E6CD96]">
                N. {nextNumbers?.nextActiveNumber || "4"}
              </strong>{" "}
              · Prossima Autofattura Estera:{" "}
              <strong className="font-mono text-[#E6CD96]">
                {nextNumbers?.nextRcNumber || "41/RC"}
              </strong>{" "}
              · Archivio totale: <strong>{stats.totalAll}</strong> documenti
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSyncSdi}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-sm border border-[#C5A059]/50 bg-[#C5A059] px-3.5 py-2 text-[0.65rem] font-bold uppercase tracking-wider text-[#012236] transition hover:bg-[#d8b672] disabled:opacity-60"
        >
          {syncing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Sincronizza da SDI
        </button>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-1 border-b border-[#E5E0D5] bg-[#F8F7F4] px-4 pt-3">
        {(
          [
            {
              id: "registry",
              label: `Registro Fatture (${stats.totalAll})`,
              icon: FileText,
            },
            {
              id: "foreign",
              label: "Nuova Autofattura Estera (TD18 / TD17 / TD19)",
              icon: Globe2,
            },
            {
              id: "suppliers",
              label: `Rubrica Fornitori (${suppliers.length})`,
              icon: Building2,
            },
            {
              id: "archive",
              label: `Archivio Danea & Conservazione (${archives.length})`,
              icon: Archive,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-t-sm border border-b-0 px-4 py-2.5 text-xs font-semibold transition-colors",
                active
                  ? "border-[#E5E0D5] bg-white text-[#012236]"
                  : "border-transparent bg-transparent text-graphite-soft hover:text-ink",
              )}
            >
              <Icon className={cn("h-3.5 w-3.5", active ? "text-[#C5A059]" : "")} />
              {t.label}
            </button>
          );
        })}
      </div>

      {bannerMsg && (
        <div
          className={cn(
            "flex items-center gap-2 border-b px-5 py-3 text-xs font-medium",
            bannerMsg.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800",
          )}
        >
          {bannerMsg.tone === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          )}
          <span>{bannerMsg.text}</span>
        </div>
      )}

      {/* ================================================================
          TAB 1 — REGISTRO FATTURE (1.750+)
          ================================================================ */}
      {activeTab === "registry" && (
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "all", label: `Tutte (${stats.totalAll})` },
                  { id: "inbound", label: `Ricevute (${stats.totalInbound})` },
                  { id: "outbound", label: `Emesse (${stats.totalOutbound})` },
                  { id: "self", label: `Autofatture Estere (${stats.totalSelfInvoices})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setDirFilter(f.id);
                    setPageOffset(0);
                  }}
                  className={cn(
                    "rounded-sm border px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-wider transition",
                    dirFilter === f.id
                      ? "border-[#012236] bg-[#012236] text-[#C5A059]"
                      : "border-[#E5E0D5] bg-[#F8F7F4] text-graphite hover:bg-white",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={yearFilter}
                onChange={(e) => {
                  setYearFilter(e.target.value);
                  setPageOffset(0);
                }}
                aria-label="Filtra anno fatture"
                className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
              >
                {YEAR_OPTIONS.map((y) => (
                  <option key={y} value={y}>
                    {y === "all" ? "Tutti gli anni (2020–2026)" : `Anno ${y}`}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPageOffset(0);
                  }}
                  placeholder="Cerca fornitore, numero, P.IVA..."
                  className="h-9 w-56 rounded-sm border border-[#E5E0D5] bg-white pl-8 pr-3 text-xs text-ink outline-none focus:border-[#C5A059]"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-sm border border-[#E5E0D5]">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-[#E5E0D5] bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.12em] text-graphite-soft">
                <tr>
                  <th className="px-4 py-3 font-semibold">Data</th>
                  <th className="px-4 py-3 font-semibold">Tipo</th>
                  <th className="px-4 py-3 font-semibold">Numero</th>
                  <th className="px-4 py-3 font-semibold">Controparte</th>
                  <th className="px-4 py-3 text-right font-semibold">Totale</th>
                  <th className="px-4 py-3 text-center font-semibold">Stato</th>
                  <th className="px-4 py-3 text-right font-semibold">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {loadingDocs ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-graphite-soft">
                      <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#C5A059]" />
                      Caricamento registro SDI…
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-graphite-soft">
                      Nessun documento trovato per i filtri selezionati.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => {
                    const isSelf = ["TD16", "TD17", "TD18", "TD19"].includes(
                      String(doc.doc_type || "").toUpperCase(),
                    );
                    const country = (doc.counterparty_country || "IT").toUpperCase();
                    return (
                      <tr key={doc.id} className="hover:bg-[#FAF8F4]">
                        <td className="px-4 py-2.5 font-mono text-[0.7rem] text-graphite">
                          {doc.invoice_date || doc.created_at.slice(0, 10)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={cn(
                              "inline-block rounded-sm px-2 py-0.5 font-mono text-[0.62rem] font-bold",
                              isSelf
                                ? "bg-indigo-50 text-indigo-800 border border-indigo-200"
                                : doc.direction === "outbound"
                                  ? "bg-[#012236] text-[#C5A059]"
                                  : "bg-[#F8F7F4] text-ink border border-[#E5E0D5]",
                            )}
                          >
                            {doc.doc_type || "TD01"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[0.72rem] font-semibold text-ink">
                          {doc.invoice_number || "—"}
                          {doc.linked_doc_number && (
                            <span className="block text-[0.62rem] font-normal text-graphite-soft">
                              Rif. {doc.linked_doc_number}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5 font-medium text-ink">
                            {country !== "IT" && (
                              <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 font-mono text-[0.58rem] font-bold text-amber-900">
                                {country}
                              </span>
                            )}
                            <span className="truncate max-w-[260px]">
                              {doc.counterparty_name || "—"}
                            </span>
                          </div>
                          {doc.counterparty_vat && (
                            <span className="font-mono text-[0.64rem] text-graphite-soft">
                              {doc.counterparty_vat}
                            </span>
                          )}
                        </td>
                        <td
                          className={cn(
                            "px-4 py-2.5 text-right font-mono font-semibold",
                            Number(doc.total_amount) < 0 ? "text-red-700" : "text-ink",
                          )}
                        >
                          {doc.total_amount !== null ? formatPrice(Number(doc.total_amount)) : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <SdiStatusBadge status={doc.sdi_status} source={doc.source} />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <a
                              href={`/api/sdi/xml/${doc.id}?download=1`}
                              className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-white px-2 py-1 text-[0.62rem] font-semibold text-ink hover:border-[#C5A059]"
                              title="Scarica file XML FatturaPA"
                            >
                              <FileCode2 className="h-3 w-3 text-[#C5A059]" />
                              XML
                            </a>
                            {doc.provider_doc_id && (
                              <a
                                href={`/api/sdi/pdf/${doc.provider_doc_id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-white px-2 py-1 text-[0.62rem] font-semibold text-ink hover:border-[#C5A059]"
                              >
                                <Download className="h-3 w-3" />
                                PDF
                              </a>
                            )}
                            {doc.attachment_storage_path && (
                              <a
                                href={`/api/sdi/archive?path=${encodeURIComponent(doc.attachment_storage_path)}&inline=1`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-white px-2 py-1 text-[0.62rem] font-semibold text-ink hover:border-[#C5A059]"
                              >
                                <FileText className="h-3 w-3" />
                                Originale
                              </a>
                            )}
                            {isSelf && (
                              <button
                                type="button"
                                onClick={() => handleRectifySelfInvoice(doc)}
                                className="inline-flex items-center gap-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-1 text-[0.62rem] font-semibold text-amber-900 hover:bg-amber-100"
                                title="Emetti rettifica/storno negativo v1.9 con lo stesso TD"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Rettifica (-)
                              </button>
                            )}
                            {doc.direction === "inbound" && onStageInboundXml && (
                              <button
                                type="button"
                                disabled={stagingId === doc.id}
                                onClick={() => handleStageToInventory(doc)}
                                className="inline-flex items-center gap-1 rounded-sm bg-[#012236] px-2.5 py-1 text-[0.62rem] font-bold text-[#C5A059] hover:bg-[#023351] disabled:opacity-60"
                              >
                                {stagingId === doc.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <PackagePlus className="h-3 w-3" />
                                )}
                                Carica in Magazzino
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-graphite">
            <span>
              Visualizzati {documents.length} di <strong>{totalMatched}</strong> risultati
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pageOffset === 0}
                onClick={() => setPageOffset((p) => Math.max(0, p - PAGE_LIMIT))}
                className="rounded-sm border border-[#E5E0D5] bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                Precedente
              </button>
              <button
                type="button"
                disabled={pageOffset + PAGE_LIMIT >= totalMatched}
                onClick={() => setPageOffset((p) => p + PAGE_LIMIT)}
                className="rounded-sm border border-[#E5E0D5] bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
              >
                Successiva
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          TAB 2 — NUOVA AUTOFATTURA ESTERA (TD18 / TD17 / TD19)
          ================================================================ */}
      {activeTab === "foreign" && (
        <form onSubmit={handleSubmitForeign} className="p-5 space-y-5">
          {/* Quick select Real Foreign Suppliers */}
          <div className="rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#012236]">
                1. Selezione Rapida Fornitore Estero (da Anagrafica Danea)
              </p>
              <span className="text-[0.65rem] text-graphite-soft">
                Le bolle doganali extra-UE non richiedono autofattura SDI
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {foreignSuppliers.map((sup) => {
                const selected =
                  foreignForm.supplierName.toLowerCase() === sup.name.toLowerCase();
                return (
                  <button
                    key={sup.id}
                    type="button"
                    onClick={() => handleSelectForeignSupplier(sup)}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-sm border px-3 py-2 text-left text-xs transition",
                      selected
                        ? "border-[#012236] bg-[#012236] text-white"
                        : "border-[#E5E0D5] bg-white text-ink hover:border-[#C5A059]",
                    )}
                  >
                    <span
                      className={cn(
                        "rounded-sm px-1.5 py-0.5 font-mono text-[0.6rem] font-bold",
                        selected ? "bg-[#C5A059] text-[#012236]" : "bg-amber-100 text-amber-900",
                      )}
                    >
                      {sup.country_code} · {sup.default_td_type || "TD18"}
                    </span>
                    <span className="font-semibold">{sup.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core form */}
          <div className="grid gap-4 md:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Tipo Documento SDI
              </span>
              <select
                value={foreignForm.docType}
                onChange={(e) =>
                  setForeignForm((p) => ({
                    ...p,
                    docType: e.target.value as ForeignSelfInvoiceDocType,
                  }))
                }
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs font-semibold text-ink"
              >
                <option value="TD18">TD18 — Acquisto Beni Intra-UE (Spagna/Germania)</option>
                <option value="TD19">TD19 — Beni già in Italia / Extra-UE (art. 17 c.2)</option>
                <option value="TD17">TD17 — Acquisto Servizi Esteri (UE / Extra-UE)</option>
                <option value="TD16">TD16 — Integrazione Reverse Charge Interno (IT)</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                N. Progressivo (/RC)
              </span>
              <input
                type="text"
                value={foreignForm.invoiceNumber}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, invoiceNumber: e.target.value.toUpperCase() }))
                }
                placeholder="41/RC"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-sm font-bold text-ink"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Data Autofattura (Competenza IVA)
              </span>
              <input
                type="date"
                value={foreignForm.invoiceDate}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, invoiceDate: e.target.value }))
                }
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
              />
            </label>

            <label className="block md:col-span-2">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Denominazione Fornitore Estero (Cedente)
              </span>
              <input
                type="text"
                value={foreignForm.supplierName}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, supplierName: e.target.value }))
                }
                placeholder="es. Villeroy & Boch AG o Lladrò"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs font-medium text-ink"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Paese (ISO)
                </span>
                <input
                  type="text"
                  maxLength={2}
                  value={foreignForm.supplierCountry}
                  onChange={(e) =>
                    setForeignForm((p) => ({
                      ...p,
                      supplierCountry: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="DE"
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs uppercase text-ink"
                />
              </label>
              <label className="block col-span-2">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  P.IVA / VAT Estera
                </span>
                <input
                  type="text"
                  value={foreignForm.supplierVat}
                  onChange={(e) =>
                    setForeignForm((p) => ({ ...p, supplierVat: e.target.value.toUpperCase() }))
                  }
                  placeholder="137917938"
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs uppercase text-ink"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                N. Fattura Originale Fornitore *
              </span>
              <input
                type="text"
                value={foreignForm.linkedInvoiceNumber}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, linkedInvoiceNumber: e.target.value }))
                }
                placeholder="es. 124418655"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Data Fattura Originale Fornitore *
              </span>
              <input
                type="date"
                value={foreignForm.linkedInvoiceDate}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, linkedInvoiceDate: e.target.value }))
                }
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
              />
            </label>

            <div className="flex items-end">
              <div className="flex w-full overflow-hidden rounded-sm border border-[#E5E0D5]">
                <button
                  type="button"
                  onClick={() => setForeignForm((p) => ({ ...p, isStorno: false }))}
                  className={cn(
                    "flex-1 py-2.5 text-[0.65rem] font-bold uppercase tracking-wider transition",
                    !foreignForm.isStorno
                      ? "bg-[#012236] text-[#C5A059]"
                      : "bg-white text-graphite",
                  )}
                >
                  Fattura (+)
                </button>
                <button
                  type="button"
                  onClick={() => setForeignForm((p) => ({ ...p, isStorno: true }))}
                  className={cn(
                    "flex-1 py-2.5 text-[0.65rem] font-bold uppercase tracking-wider transition",
                    foreignForm.isStorno
                      ? "bg-red-700 text-white"
                      : "bg-white text-graphite",
                  )}
                >
                  Nota Credito (-)
                </button>
              </div>
            </div>

            <label className="block md:col-span-2">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Descrizione Operazione
              </span>
              <input
                type="text"
                value={foreignForm.description}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, description: e.target.value }))
                }
                placeholder="Beni"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Imponibile (€)
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={taxableInput}
                  onChange={(e) => setTaxableInput(e.target.value)}
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-sm font-semibold text-ink"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Aliquota IVA %
                </span>
                <select
                  value={foreignForm.vatRate}
                  onChange={(e) =>
                    setForeignForm((p) => ({ ...p, vatRate: Number(e.target.value) }))
                  }
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-2 text-xs font-semibold text-ink"
                >
                  <option value={22}>22% Ordinaria</option>
                  <option value={10}>10% Ridotta</option>
                  <option value={4}>4% Minima</option>
                  <option value={0}>0% Esente / Non Imp.</option>
                </select>
              </label>
            </div>

            {foreignForm.vatRate === 0 && (
              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Natura IVA (No N6.*)
                </span>
                <select
                  value={foreignForm.natura || "N3.6"}
                  onChange={(e) =>
                    setForeignForm((p) => ({ ...p, natura: e.target.value }))
                  }
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs font-semibold text-ink"
                >
                  <option value="N3.6">N3.6 — Non imponibili (deposito IVA / altre)</option>
                  <option value="N3.4">N3.4 — Non imponibili op. assimilate</option>
                  <option value="N2.1">N2.1 — Non soggette artt. 7–7-septies</option>
                  <option value="N4">N4 — Esenti</option>
                </select>
              </label>
            )}
          </div>

          {/* Deadline + Totals + Attachment */}
          <div className="grid gap-4 md:grid-cols-2">
            <div
              className={cn(
                "rounded-sm border p-4 text-xs",
                foreignDeadline.isOverdue
                  ? "border-red-200 bg-red-50 text-red-900"
                  : "border-[#E5E0D5] bg-[#FAF8F4] text-ink",
              )}
            >
              <div className="flex items-center gap-2 font-bold">
                <CalendarClock className="h-4 w-4 text-[#C5A059]" />
                <span>
                  Termine trasmissione SDI: {foreignDeadline.dueDateISO}{" "}
                  {foreignDeadline.isOverdue
                    ? `(scaduta da ${Math.abs(foreignDeadline.daysRemaining)} gg)`
                    : `(tra ${foreignDeadline.daysRemaining} gg)`}
                </span>
              </div>
              <p className="mt-1 text-[0.7rem] text-graphite">{foreignDeadline.ruleLabel}</p>

              <div className="mt-3 pt-3 border-t border-[#E5E0D5] flex items-center justify-between">
                <span>Allegato PDF fornitore (archivio privato):</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.65rem] font-semibold hover:border-[#C5A059]">
                  <Upload className="h-3.5 w-3.5 text-[#C5A059]" />
                  <span>{foreignPdf ? foreignPdf.filename : "Allega PDF"}</span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={handleForeignPdfChange}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] p-4 flex flex-col justify-between">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="block text-[0.6rem] uppercase tracking-wider text-graphite-soft">
                    Imponibile
                  </span>
                  <strong className="font-mono text-sm text-ink">{formatPrice(netVal)}</strong>
                </div>
                <div>
                  <span className="block text-[0.6rem] uppercase tracking-wider text-graphite-soft">
                    IVA ({foreignForm.vatRate}%)
                  </span>
                  <strong className="font-mono text-sm text-ink">{formatPrice(vatVal)}</strong>
                </div>
                <div>
                  <span className="block text-[0.6rem] uppercase tracking-wider text-graphite-soft">
                    Totale Doc.
                  </span>
                  <strong
                    className={cn(
                      "font-mono text-base font-bold",
                      totalVal < 0 ? "text-red-700" : "text-[#012236]",
                    )}
                  >
                    {formatPrice(totalVal)}
                  </strong>
                </div>
              </div>

              {!foreignValidation.isValid && (
                <p className="mt-2 text-[0.7rem] font-semibold text-red-700">
                  {Object.values(foreignValidation.errors)[0]}
                </p>
              )}
              {foreignValidation.warnings.map((w) => (
                <p key={w} className="mt-1 text-[0.7rem] font-medium text-amber-800">
                  {w}
                </p>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowXmlPreview((v) => !v)}
              className="inline-flex items-center gap-2 rounded-sm border border-[#E5E0D5] bg-white px-4 py-2.5 text-xs font-semibold text-ink hover:bg-[#F8F7F4]"
            >
              <Code className="h-4 w-4 text-[#C5A059]" />
              {showXmlPreview ? "Nascondi Anteprima XML" : "Anteprima XML FPR12"}
            </button>

            <button
              type="submit"
              disabled={sendingForeign || !foreignValidation.isValid}
              className="inline-flex items-center gap-2 rounded-sm bg-[#012236] px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-[#C5A059] transition hover:bg-[#023351] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sendingForeign ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {sendingForeign
                ? "Trasmissione in corso…"
                : `Trasmetti ${foreignForm.docType} allo SDI`}
            </button>
          </div>

          {showXmlPreview && (
            <pre className="max-h-72 overflow-auto rounded-sm bg-[#012236] p-4 font-mono text-[0.7rem] leading-relaxed text-[#E6CD96]">
              {foreignXmlPreview}
            </pre>
          )}
        </form>
      )}

      {/* ================================================================
          TAB 3 — RUBRICA FORNITORI
          ================================================================ */}
      {activeTab === "suppliers" && (
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "foreign", label: `Esteri (${foreignSuppliers.length})` },
                  { id: "italian", label: `Italiani (${suppliers.length - foreignSuppliers.length})` },
                  { id: "all", label: `Tutti (${suppliers.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSupFilter(f.id)}
                  className={cn(
                    "rounded-sm border px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-wider",
                    supFilter === f.id
                      ? "border-[#012236] bg-[#012236] text-[#C5A059]"
                      : "border-[#E5E0D5] bg-[#F8F7F4] text-graphite",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                <input
                  type="search"
                  value={supSearch}
                  onChange={(e) => setSupSearch(e.target.value)}
                  placeholder="Cerca fornitore o P.IVA..."
                  className="h-9 w-52 rounded-sm border border-[#E5E0D5] bg-white pl-8 pr-3 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => setNewSupOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-sm bg-[#C5A059] px-3.5 py-2 text-[0.65rem] font-bold uppercase tracking-wider text-[#012236]"
              >
                <Plus className="h-3.5 w-3.5" />
                Nuovo Fornitore
              </button>
            </div>
          </div>

          {newSupOpen && (
            <form
              onSubmit={handleCreateSupplier}
              className="grid gap-3 rounded-sm border border-[#C5A059]/40 bg-[#FAF8F4] p-4 md:grid-cols-3 text-xs"
            >
              <input
                type="text"
                required
                placeholder="Ragione Sociale *"
                value={newSup.name}
                onChange={(e) => setNewSup((p) => ({ ...p, name: e.target.value }))}
                className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-3"
              />
              <input
                type="text"
                maxLength={2}
                required
                placeholder="Paese ISO (es. ES, DE, IT)"
                value={newSup.country_code}
                onChange={(e) =>
                  setNewSup((p) => ({ ...p, country_code: e.target.value.toUpperCase() }))
                }
                className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono uppercase"
              />
              <input
                type="text"
                placeholder="Partita IVA / VAT"
                value={newSup.vat_number}
                onChange={(e) =>
                  setNewSup((p) => ({ ...p, vat_number: e.target.value.toUpperCase() }))
                }
                className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono uppercase"
              />
              <input
                type="text"
                placeholder="Indirizzo"
                value={newSup.address}
                onChange={(e) => setNewSup((p) => ({ ...p, address: e.target.value }))}
                className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-3"
              />
              <input
                type="text"
                placeholder="Città"
                value={newSup.city}
                onChange={(e) => setNewSup((p) => ({ ...p, city: e.target.value }))}
                className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-3"
              />
              <div className="flex gap-2">
                <select
                  value={newSup.default_td_type}
                  onChange={(e) =>
                    setNewSup((p) => ({
                      ...p,
                      default_td_type: e.target.value as ForeignSelfInvoiceDocType,
                    }))
                  }
                  className="h-9 flex-1 rounded-sm border border-[#E5E0D5] bg-white px-2"
                >
                  <option value="TD18">TD18 (Beni UE)</option>
                  <option value="TD19">TD19 (Extra-UE / in IT)</option>
                  <option value="TD17">TD17 (Servizi)</option>
                </select>
                <button
                  type="submit"
                  disabled={savingSup}
                  className="rounded-sm bg-[#012236] px-4 font-bold uppercase text-[#C5A059]"
                >
                  {savingSup ? "Salvo..." : "Salva"}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-sm border border-[#E5E0D5]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E5E0D5] bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.12em] text-graphite-soft">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Fornitore</th>
                  <th className="px-4 py-2.5 font-semibold">Paese</th>
                  <th className="px-4 py-2.5 font-semibold">Partita IVA</th>
                  <th className="px-4 py-2.5 font-semibold">Città / Sede</th>
                  <th className="px-4 py-2.5 font-semibold">Tipo SDI</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Azione</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {filteredSuppliers.map((sup) => (
                  <tr key={sup.id} className="hover:bg-[#FAF8F4]">
                    <td className="px-4 py-2.5 font-semibold text-ink">{sup.name}</td>
                    <td className="px-4 py-2.5 font-mono">
                      <span
                        className={cn(
                          "rounded-sm px-2 py-0.5 text-[0.62rem] font-bold",
                          sup.is_foreign
                            ? "bg-amber-100 text-amber-900"
                            : "bg-[#F8F7F4] text-graphite",
                        )}
                      >
                        {sup.country_code} {COUNTRY_BADGES[sup.country_code] ? `· ${COUNTRY_BADGES[sup.country_code]}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-graphite">
                      {sup.vat_number || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-graphite">
                      {[sup.city, sup.province].filter(Boolean).join(" ") || "—"}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-[#012236]">
                      {sup.default_td_type || (sup.is_foreign ? "TD18" : "TD01")}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {sup.is_foreign ? (
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectForeignSupplier(sup);
                            setActiveTab("foreign");
                          }}
                          className="inline-flex items-center gap-1 rounded-sm bg-[#012236] px-2.5 py-1 text-[0.62rem] font-bold text-[#C5A059]"
                        >
                          <FilePlus2 className="h-3 w-3" />
                          Emetti Autofattura
                        </button>
                      ) : (
                        <span className="text-[0.65rem] text-graphite-soft">Fornitore IT</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================
          TAB 4 — ARCHIVIO DANEA & CONSERVAZIONE
          ================================================================ */}
      {activeTab === "archive" && (
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-start gap-3">
              <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div className="text-xs text-emerald-950">
                <p className="font-bold">
                  Conservazione Sostitutiva a Norma (10 anni) TeamSystem ATTIVA (2019–2026)
                </p>
                <p className="mt-0.5 text-emerald-800">
                  Delega firmata da Speranza Calabrese (`CLBSRN65C43F912T`) acquisita. Tutte le
                  nuove fatture e autofatture inviate su `5NYCUR5` vengono inoltre conservate gratis
                  per 10 anni sul portale Agenzia delle Entrate.
                </p>
              </div>
            </div>
            {delegaArchive && (
              <a
                href={`/api/sdi/archive?path=${encodeURIComponent(delegaArchive.storage_path)}&inline=1`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-sm bg-emerald-700 px-3.5 py-2 text-[0.65rem] font-bold uppercase tracking-wider text-white hover:bg-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                Apri Delega PDF
              </a>
            )}
          </div>

          <div className="rounded-sm border border-[#E5E0D5] bg-[#FAF8F4] px-4 py-2.5 text-[0.7rem] text-graphite flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#C5A059]" />
            <span>
              Tutti i file storici di Danea sono custoditi nel bucket cloud privato isolato di
              Oro&amp;Co (`oroeco-fiscal-archive`), scaricabili solo dal gestionale autenticato.
            </span>
          </div>

          <div className="overflow-x-auto rounded-sm border border-[#E5E0D5]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E5E0D5] bg-[#F8F7F4] text-[0.62rem] uppercase tracking-[0.12em] text-graphite-soft">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Documento / Pacchetto</th>
                  <th className="px-4 py-2.5 font-semibold">Periodo</th>
                  <th className="px-4 py-2.5 text-center font-semibold">Elementi</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Dimensione</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Download Privato</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE0]">
                {archives.map((arc) => (
                  <tr key={arc.id} className="hover:bg-[#FAF8F4]">
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-ink block">{arc.title}</span>
                      <span className="font-mono text-[0.64rem] text-graphite-soft">
                        {arc.filename}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-graphite">
                      {arc.year_label || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono text-graphite">
                      {arc.item_count ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-graphite">
                      {formatBytes(arc.size_bytes)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <a
                        href={`/api/sdi/archive?path=${encodeURIComponent(arc.storage_path)}`}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-[#012236] bg-[#012236] px-3 py-1.5 text-[0.62rem] font-bold uppercase tracking-wider text-[#C5A059] hover:bg-[#023351]"
                      >
                        <Download className="h-3 w-3" />
                        Scarica
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
