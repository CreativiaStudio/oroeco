"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import {
  buildForeignSelfInvoiceXml,
  buildItalianInvoiceXml,
  computeForeignDeadline,
  computeItalianInvoiceTotals,
  type ForeignSelfInvoiceDocType,
  type ForeignSelfInvoiceInput,
  type ItalianCustomerKind,
  type ItalianInvoiceDocType,
  type ItalianInvoiceInput,
  type ItalianInvoiceLine,
  OROECO_CEDENTE,
  validateForeignSelfInvoice,
  validateItalianInvoice,
} from "@/lib/sdiProtocol";
import { cn, formatPrice } from "@/lib/utils";

type HubTab = "registry" | "italian" | "foreign" | "suppliers" | "archive";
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

const DOC_TYPE_OPTIONS = [
  { value: "all", label: "Tutti i tipi" },
  { value: "TD01", label: "TD01 · Fattura" },
  { value: "TD04", label: "TD04 · Nota di credito" },
  { value: "TD16", label: "TD16 · Reverse charge IT" },
  { value: "TD17", label: "TD17 · Servizi estero" },
  { value: "TD18", label: "TD18 · Beni UE" },
  { value: "TD19", label: "TD19 · Beni extra-UE" },
  { value: "TD24", label: "TD24 · Fattura differita" },
];

const SDI_STATUS_OPTIONS = [
  { value: "all", label: "Tutti gli stati" },
  { value: "ok", label: "Consegnate / Accettate" },
  { value: "pending", label: "Inviate / In attesa" },
  { value: "error", label: "Errori / Rifiutate" },
];

const SDI_SORT_OPTIONS = [
  { value: "date_desc", label: "Data: più recenti" },
  { value: "date_asc", label: "Data: più vecchie" },
  { value: "amount_desc", label: "Importo: decrescente" },
  { value: "amount_asc", label: "Importo: crescente" },
  { value: "counterparty_asc", label: "Controparte: A–Z" },
];

const EMPTY_FOREIGN_FORM: ForeignSelfInvoiceInput & { isStorno: boolean; causale: string } = {
  docType: "TD18",
  invoiceNumber: "41/RC",
  invoiceDate: new Date().toISOString().slice(0, 10),
  supplierName: "Villeroy & Boch AG",
  supplierCountry: "DE",
  supplierVat: "137917938",
  supplierAddress: "Saaruferstraße",
  supplierPostalCode: "66693",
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
  causale: "",
};

const EMPTY_ITALIAN_LINE: ItalianInvoiceLine = {
  description: "",
  quantity: 1,
  unitPrice: 0,
  vatRate: 22,
  natura: "",
};

const EMPTY_ITALIAN_FORM: ItalianInvoiceInput = {
  docType: "TD01",
  invoiceNumber: "4",
  invoiceDate: new Date().toISOString().slice(0, 10),
  customerKind: "b2b",
  ragioneSociale: "",
  firstName: "",
  lastName: "",
  partitaIva: "",
  codiceFiscale: "",
  codiceDestinatario: "",
  pec: "",
  indirizzo: "",
  cap: "",
  comune: "",
  provincia: "",
  nazione: "IT",
  splitPayment: false,
  pricesIncludeVat: true,
  lines: [{ ...EMPTY_ITALIAN_LINE }],
  applyBollo: false,
  causale: "",
  linkedInvoiceNumber: "",
  linkedInvoiceDate: "",
  paymentConditions: "TP02",
  paymentMethod: "MP08",
  paymentDueDate: new Date().toISOString().slice(0, 10),
  iban: OROECO_CEDENTE.iban,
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
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [docTypeFilter, setDocTypeFilter] = useState<string>("all");
  const [sdiStatusFilter, setSdiStatusFilter] = useState<string>("all");
  const [sortFilter, setSortFilter] = useState<string>("date_desc");
  const [invoiceNumberFilter, setInvoiceNumberFilter] = useState<string>("");
  const [counterpartyFilter, setCounterpartyFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedFilters, setDebouncedFilters] = useState({
    search: "",
    invoiceNumber: "",
    counterparty: "",
  });
  const [pageOffset, setPageOffset] = useState(0);
  const PAGE_LIMIT = 50;
  const metaLoadedRef = useRef(false);
  const pendingMetaRefreshRef = useRef(false);
  const prevDebouncedRef = useRef({ search: "", invoiceNumber: "", counterparty: "" });
  const abortRef = useRef<AbortController | null>(null);

  const [loadingDocs, setLoadingDocs] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [stagingId, setStagingId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  // Form Fattura Italiana Standalone (TD01 / TD04 / TD24)
  const [italianForm, setItalianForm] = useState<ItalianInvoiceInput>(EMPTY_ITALIAN_FORM);
  const [itNumTouched, setItNumTouched] = useState(false);
  const [showItalianXmlPreview, setShowItalianXmlPreview] = useState(false);
  const [sendingItalian, setSendingItalian] = useState(false);

  // Form Autofattura Estera
  const [foreignForm, setForeignForm] = useState(EMPTY_FOREIGN_FORM);
  const [rcNumTouched, setRcNumTouched] = useState(false);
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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = {
        search: searchQuery.trim(),
        invoiceNumber: invoiceNumberFilter.trim(),
        counterparty: counterpartyFilter.trim(),
      };
      const prev = prevDebouncedRef.current;
      if (
        prev.search === next.search &&
        prev.invoiceNumber === next.invoiceNumber &&
        prev.counterparty === next.counterparty
      ) {
        return;
      }
      prevDebouncedRef.current = next;
      setDebouncedFilters(next);
      setPageOffset(0);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchQuery, invoiceNumberFilter, counterpartyFilter]);

  const hasActiveInvoiceFilters =
    dirFilter !== "all" ||
    yearFilter !== String(MAX_ARCHIVE_YEAR) ||
    dateFrom !== "" ||
    dateTo !== "" ||
    docTypeFilter !== "all" ||
    sdiStatusFilter !== "all" ||
    sortFilter !== "date_desc" ||
    invoiceNumberFilter.trim() !== "" ||
    counterpartyFilter.trim() !== "" ||
    searchQuery.trim() !== "";

  const resetInvoiceFilters = () => {
    setDirFilter("all");
    setYearFilter(String(MAX_ARCHIVE_YEAR));
    setDateFrom("");
    setDateTo("");
    setDocTypeFilter("all");
    setSdiStatusFilter("all");
    setSortFilter("date_desc");
    setInvoiceNumberFilter("");
    setCounterpartyFilter("");
    setSearchQuery("");
    const emptyFilters = { search: "", invoiceNumber: "", counterparty: "" };
    prevDebouncedRef.current = emptyFilters;
    setDebouncedFilters(emptyFilters);
    setPageOffset(0);
  };

  const loadSdiStatus = useCallback(async (opts?: { refreshMeta?: boolean }) => {
    if (opts?.refreshMeta) {
      pendingMetaRefreshRef.current = true;
    }
    const wantMeta = pendingMetaRefreshRef.current || !metaLoadedRef.current;
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoadingDocs(true);
    try {
      const qs = new URLSearchParams({
        direction: dirFilter,
        year: yearFilter,
        docType: docTypeFilter,
        sdiStatus: sdiStatusFilter,
        sort: sortFilter,
        search: debouncedFilters.search,
        invoiceNumber: debouncedFilters.invoiceNumber,
        counterparty: debouncedFilters.counterparty,
        includeMeta: wantMeta ? "1" : "0",
        limit: String(PAGE_LIMIT),
        offset: String(pageOffset),
      });
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);

      const res = await fetch(`/api/sdi/status?${qs.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (controller.signal.aborted || abortRef.current !== controller) return;
      const data = await res.json().catch(() => null);
      if (controller.signal.aborted || abortRef.current !== controller || !data) return;
      if (!res.ok || data.ok === false || data.warning) {
        setBannerMsg({
          tone: "err",
          text: data.warning || data.error || "Errore durante il caricamento del registro SDI.",
        });
        if (!res.ok || data.ok === false) return;
      }
      if (data.config) setConfig(data.config);
      if (data.nextNumbers) {
        setNextNumbers(data.nextNumbers);
      }
      if (data.stats) setStats(data.stats);
      if (Array.isArray(data.documents)) setDocuments(data.documents);
      if (typeof data.totalMatched === "number") setTotalMatched(data.totalMatched);
      if (Array.isArray(data.archives)) setArchives(data.archives);
      if (wantMeta) {
        metaLoadedRef.current = true;
        pendingMetaRefreshRef.current = false;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      /* ignore network hiccup */
    } finally {
      if (abortRef.current === controller) {
        setLoadingDocs(false);
      }
    }
  }, [
    dirFilter,
    yearFilter,
    dateFrom,
    dateTo,
    docTypeFilter,
    sdiStatusFilter,
    sortFilter,
    debouncedFilters.search,
    debouncedFilters.invoiceNumber,
    debouncedFilters.counterparty,
    pageOffset,
  ]);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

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

  // Aggiorna progressivi automatici (attiva e /RC) quando cambia nextNumbers
  useEffect(() => {
    if (nextNumbers?.nextRcNumber && !rcNumTouched) {
      setForeignForm((prev) => ({ ...prev, invoiceNumber: nextNumbers.nextRcNumber }));
    }
  }, [nextNumbers?.nextRcNumber, rcNumTouched]);

  useEffect(() => {
    if (nextNumbers?.nextActiveNumber && !itNumTouched) {
      setItalianForm((prev) => ({ ...prev, invoiceNumber: nextNumbers.nextActiveNumber }));
    }
  }, [nextNumbers?.nextActiveNumber, itNumTouched]);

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
      await loadSdiStatus({ refreshMeta: true });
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
      causale: `Storno / rettifica autofattura ${doc.invoice_number || ""}`.trim(),
    });
    setRcNumTouched(false);
    setTaxableInput(estNet.toFixed(2));
    setActiveTab("foreign");
  };

  const italianTotals = useMemo(
    () => computeItalianInvoiceTotals(italianForm),
    [italianForm],
  );

  const italianValidation = useMemo(
    () => validateItalianInvoice(italianForm),
    [italianForm],
  );

  const italianXmlPreview = useMemo(() => {
    if (!showItalianXmlPreview) return "";
    return buildItalianInvoiceXml(italianForm);
  }, [showItalianXmlPreview, italianForm]);

  const handleItalianKindChange = (kind: ItalianCustomerKind) => {
    setItalianForm((prev) => ({
      ...prev,
      customerKind: kind,
      partitaIva: kind === "b2c" ? "" : prev.partitaIva,
      codiceDestinatario:
        kind === "b2c"
          ? "0000000"
          : kind === "pa"
            ? prev.codiceDestinatario === "0000000"
              ? ""
              : prev.codiceDestinatario.slice(0, 6)
            : prev.codiceDestinatario === "0000000"
              ? ""
              : prev.codiceDestinatario,
      splitPayment: kind === "pa" ? prev.splitPayment : false,
    }));
  };

  const handleItalianLineChange = (
    idx: number,
    patch: Partial<ItalianInvoiceLine>,
  ) => {
    setItalianForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line, i) => {
        if (i !== idx) return line;
        const updated = { ...line, ...patch };
        if (patch.vatRate !== undefined) {
          updated.natura = patch.vatRate === 0 ? updated.natura || "N5" : "";
        }
        return updated;
      }),
    }));
  };

  const handleAddItalianLine = () => {
    setItalianForm((prev) => ({
      ...prev,
      lines: [...prev.lines, { ...EMPTY_ITALIAN_LINE }],
    }));
  };

  const handleRemoveItalianLine = (idx: number) => {
    setItalianForm((prev) => ({
      ...prev,
      lines: prev.lines.length > 1 ? prev.lines.filter((_, i) => i !== idx) : prev.lines,
    }));
  };

  const handleSubmitItalian = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!italianValidation.isValid) {
      setBannerMsg({
        tone: "err",
        text: Object.values(italianValidation.errors)[0] || "Compila tutti i campi obbligatori.",
      });
      return;
    }

    setSendingItalian(true);
    setBannerMsg(null);
    try {
      const xmlFatturaPA = buildItalianInvoiceXml(italianForm);
      const counterpartyName =
        italianForm.customerKind === "b2c"
          ? `${italianForm.firstName || ""} ${italianForm.lastName || ""}`.trim()
          : (italianForm.ragioneSociale || "").trim();
      const counterpartyVat =
        (italianForm.partitaIva || "").trim() || (italianForm.codiceFiscale || "").trim().toUpperCase();

      const res = await fetch("/api/sdi/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          xmlFatturaPA,
          invoiceNumber: italianForm.invoiceNumber.trim(),
          invoiceDate: italianForm.invoiceDate,
          docType: italianForm.docType,
          counterpartyName,
          counterpartyVat,
          counterpartyCountry: (italianForm.nazione || "IT").toUpperCase(),
          linkedDocNumber: italianForm.linkedInvoiceNumber?.trim() || undefined,
          linkedDocDate: italianForm.linkedInvoiceDate?.trim() || undefined,
          totalAmount: italianTotals.totalDocument,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setBannerMsg({
          tone: "err",
          text: data?.error || "Trasmissione fattura italiana non riuscita.",
        });
        return;
      }

      setBannerMsg({
        tone: "ok",
        text: `Fattura ${italianForm.docType} n. ${italianForm.invoiceNumber} trasmessa in modalità ${data.mode === "prod" ? "PRODUZIONE" : "SANDBOX TEST"} (ID SDI ${data?.providerResponse?.sdi_identificativo || data?.providerResponse?.id}).`,
      });
      setItNumTouched(false);
      setItalianForm({
        ...EMPTY_ITALIAN_FORM,
        invoiceDate: new Date().toISOString().slice(0, 10),
        paymentDueDate: new Date().toISOString().slice(0, 10),
      });
      setShowItalianXmlPreview(false);
      pendingMetaRefreshRef.current = true;
      setActiveTab("registry");
      setPageOffset(0);
      if (dirFilter === "outbound" && pageOffset === 0) {
        await loadSdiStatus({ refreshMeta: true });
      } else {
        setDirFilter("outbound");
      }
    } finally {
      setSendingItalian(false);
    }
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
      setRcNumTouched(false);
      setForeignForm((prev) => ({
        ...prev,
        linkedInvoiceNumber: "",
        causale: "",
        isStorno: false,
      }));
      setTaxableInput("0.00");
      setShowXmlPreview(false);
      pendingMetaRefreshRef.current = true;
      setActiveTab("registry");
      setPageOffset(0);
      if (dirFilter === "self" && pageOffset === 0) {
        await loadSdiStatus({ refreshMeta: true });
      } else {
        setDirFilter("self");
      }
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
              id: "italian",
              label: "Nuova Fattura IT (TD01 / TD04)",
              icon: Receipt,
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
          <div className="space-y-2.5 rounded-sm border border-[#E5E0D5] bg-[#FAF9F5] p-3">
            {/* Riga 1: Direzione + Anno + Tipo Documento + Stato + Ordinamento */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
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
                        : "border-[#E5E0D5] bg-white text-graphite hover:border-[#C5A059]",
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={yearFilter}
                  disabled={Boolean(dateFrom || dateTo)}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    setPageOffset(0);
                  }}
                  aria-label="Filtra anno fatture"
                  title={dateFrom || dateTo ? "Disattivo mentre è impostato l'intervallo Dal/Al" : "Filtra per anno"}
                  className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs text-ink outline-none focus:border-[#C5A059] disabled:opacity-50"
                >
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={y}>
                      {y === "all" ? "Tutti gli anni" : `Anno ${y}`}
                    </option>
                  ))}
                </select>

                <select
                  value={docTypeFilter}
                  onChange={(e) => {
                    setDocTypeFilter(e.target.value);
                    setPageOffset(0);
                  }}
                  aria-label="Filtra tipo documento"
                  className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                >
                  {DOC_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <select
                  value={sdiStatusFilter}
                  onChange={(e) => {
                    setSdiStatusFilter(e.target.value);
                    setPageOffset(0);
                  }}
                  aria-label="Filtra stato SDI"
                  className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                >
                  {SDI_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <select
                  value={sortFilter}
                  onChange={(e) => {
                    setSortFilter(e.target.value);
                    setPageOffset(0);
                  }}
                  aria-label="Ordina fatture"
                  className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                >
                  {SDI_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Riga 2: Intervallo Date + Numero Fattura + Controparte/P.IVA + Ricerca libera */}
            <div className="flex flex-wrap items-end gap-2 border-t border-[#EAE4D9] pt-2.5">
              <label className="flex flex-col gap-0.5 text-[0.6rem] font-semibold uppercase tracking-wider text-graphite-soft">
                <span>Dal</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPageOffset(0);
                  }}
                  className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs font-normal text-ink outline-none focus:border-[#C5A059]"
                />
              </label>

              <label className="flex flex-col gap-0.5 text-[0.6rem] font-semibold uppercase tracking-wider text-graphite-soft">
                <span>Al</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPageOffset(0);
                  }}
                  className="h-9 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs font-normal text-ink outline-none focus:border-[#C5A059]"
                />
              </label>

              <label className="flex flex-col gap-0.5 text-[0.6rem] font-semibold uppercase tracking-wider text-graphite-soft">
                <span>N. Fattura</span>
                <input
                  type="search"
                  value={invoiceNumberFilter}
                  onChange={(e) => setInvoiceNumberFilter(e.target.value)}
                  placeholder="Es. 41/RC o 12"
                  className="h-9 w-36 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs font-normal text-ink outline-none focus:border-[#C5A059]"
                />
              </label>

              <label className="flex flex-col gap-0.5 text-[0.6rem] font-semibold uppercase tracking-wider text-graphite-soft">
                <span>Controparte / P.IVA</span>
                <input
                  type="search"
                  value={counterpartyFilter}
                  onChange={(e) => setCounterpartyFilter(e.target.value)}
                  placeholder="Ragione sociale o P.IVA"
                  className="h-9 w-48 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs font-normal text-ink outline-none focus:border-[#C5A059]"
                />
              </label>

              <div className="flex min-w-[180px] flex-1 flex-col gap-0.5 text-[0.6rem] font-semibold uppercase tracking-wider text-graphite-soft">
                <label htmlFor="sdi-quick-search">Ricerca rapida</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                  <input
                    id="sdi-quick-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cerca fornitore, numero, tipo, ID SDI..."
                    className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white pl-8 pr-3 text-xs font-normal text-ink outline-none focus:border-[#C5A059]"
                  />
                </div>
              </div>

              {hasActiveInvoiceFilters && (
                <button
                  type="button"
                  onClick={resetInvoiceFilters}
                  className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-3 text-[0.68rem] font-semibold text-graphite transition hover:border-[#C5A059] hover:text-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Azzera filtri
                </button>
              )}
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
              {totalMatched === 0 || documents.length === 0
                ? `${totalMatched} risultat${totalMatched === 1 ? "o" : "i"}`
                : `Pagina ${Math.min(Math.floor(pageOffset / PAGE_LIMIT) + 1, Math.max(1, Math.ceil(totalMatched / PAGE_LIMIT)))} di ${Math.max(1, Math.ceil(totalMatched / PAGE_LIMIT))} · visualizzati ${pageOffset + 1}–${Math.min(totalMatched, pageOffset + documents.length)} di ${totalMatched} risultati`}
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
          TAB 2 — NUOVA FATTURA ITALIANA (TD01 / TD04 / TD24)
          ================================================================ */}
      {activeTab === "italian" && (
        <form onSubmit={handleSubmitItalian} className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] p-4">
            <div>
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#012236]">
                1. Tipo Destinatario (FatturaPA v1.2)
              </p>
              <p className="text-[0.7rem] text-graphite-soft">
                B2B Azienda (FPR12), Privato B2C con Nome/Cognome + CF, oppure Ente Pubblico (FPA12)
              </p>
            </div>
            <div className="inline-flex flex-wrap gap-1.5">
              {(
                [
                  { id: "b2b", label: "Azienda / P.IVA (B2B)", icon: Building2 },
                  { id: "b2c", label: "Privato / CF (B2C)", icon: User },
                  { id: "pa", label: "Pubblica Amm. (PA)", icon: Landmark },
                ] as const
              ).map((k) => {
                const Icon = k.icon;
                const active = italianForm.customerKind === k.id;
                return (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => handleItalianKindChange(k.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-sm border px-3 py-2 text-xs font-semibold transition",
                      active
                        ? "border-[#012236] bg-[#012236] text-[#C5A059]"
                        : "border-[#E5E0D5] bg-white text-ink hover:border-[#C5A059]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {k.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Documento & Riferimento TD04 */}
          <div className="grid gap-4 md:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Tipo Documento SDI
              </span>
              <select
                value={italianForm.docType}
                onChange={(e) =>
                  setItalianForm((p) => ({
                    ...p,
                    docType: e.target.value as ItalianInvoiceDocType,
                  }))
                }
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs font-semibold text-ink"
              >
                <option value="TD01">TD01 — Fattura Immediata</option>
                <option value="TD04">TD04 — Nota di Credito</option>
                <option value="TD24">TD24 — Fattura Differita</option>
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Numero Fattura *
              </span>
              <input
                type="text"
                value={italianForm.invoiceNumber}
                onChange={(e) => {
                  setItNumTouched(true);
                  setItalianForm((p) => ({ ...p, invoiceNumber: e.target.value }));
                }}
                placeholder="4"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-sm font-bold text-ink"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Data Emissione *
              </span>
              <input
                type="date"
                value={italianForm.invoiceDate}
                onChange={(e) =>
                  setItalianForm((p) => ({
                    ...p,
                    invoiceDate: e.target.value,
                    paymentDueDate: p.paymentDueDate || e.target.value,
                  }))
                }
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Causale (opz.)
              </span>
              <input
                type="text"
                value={italianForm.causale || ""}
                onChange={(e) =>
                  setItalianForm((p) => ({ ...p, causale: e.target.value }))
                }
                placeholder="Es. Vendita / Riparazione"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
              />
            </label>

            {italianForm.docType === "TD04" && (
              <>
                <label className="block md:col-span-2">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    N. Fattura da stornare (opz. DatiFattureCollegate)
                  </span>
                  <input
                    type="text"
                    value={italianForm.linkedInvoiceNumber || ""}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, linkedInvoiceNumber: e.target.value }))
                    }
                    placeholder="es. 3"
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
                  />
                </label>
                <label className="block md:col-span-2">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    Data Fattura originale
                  </span>
                  <input
                    type="date"
                    value={italianForm.linkedInvoiceDate || ""}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, linkedInvoiceDate: e.target.value }))
                    }
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
                  />
                </label>
              </>
            )}
          </div>

          {/* Anagrafica Cliente */}
          <div className="rounded-sm border border-[#E5E0D5] p-4 space-y-4">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#012236]">
              2. Dati Anagrafici e Indirizzo Cliente
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              {italianForm.customerKind === "b2c" ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                      Nome *
                    </span>
                    <input
                      type="text"
                      value={italianForm.firstName || ""}
                      onChange={(e) =>
                        setItalianForm((p) => ({ ...p, firstName: e.target.value }))
                      }
                      placeholder="Mario"
                      className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                      Cognome *
                    </span>
                    <input
                      type="text"
                      value={italianForm.lastName || ""}
                      onChange={(e) =>
                        setItalianForm((p) => ({ ...p, lastName: e.target.value }))
                      }
                      placeholder="Rossi"
                      className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
                    />
                  </label>
                </>
              ) : (
                <label className="block md:col-span-2">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    {italianForm.customerKind === "pa"
                      ? "Denominazione Ente PA *"
                      : "Ragione Sociale *"}
                  </span>
                  <input
                    type="text"
                    value={italianForm.ragioneSociale || ""}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, ragioneSociale: e.target.value }))
                    }
                    placeholder="Es. Azienda Cliente S.r.l."
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs font-medium text-ink"
                  />
                </label>
              )}

              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Codice Fiscale {italianForm.customerKind === "b2c" ? "*" : "(Opz. / PA)"}
                </span>
                <input
                  type="text"
                  maxLength={16}
                  value={italianForm.codiceFiscale || ""}
                  onChange={(e) =>
                    setItalianForm((p) => ({
                      ...p,
                      codiceFiscale: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="RSSMRA80A01H703S"
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs uppercase text-ink"
                />
              </label>

              {italianForm.customerKind !== "b2c" && (
                <label className="block">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    Partita IVA (11 cifre) {italianForm.customerKind === "b2b" ? "*" : ""}
                  </span>
                  <input
                    type="text"
                    maxLength={11}
                    value={italianForm.partitaIva || ""}
                    onChange={(e) =>
                      setItalianForm((p) => ({
                        ...p,
                        partitaIva: e.target.value.replace(/\D/g, ""),
                      }))
                    }
                    placeholder="01234567890"
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs text-ink"
                  />
                </label>
              )}

              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  {italianForm.customerKind === "pa"
                    ? "Codice Univoco Ufficio PA (6 ch) *"
                    : "Codice Destinatario SDI (7 ch)"}
                </span>
                <input
                  type="text"
                  maxLength={italianForm.customerKind === "pa" ? 6 : 7}
                  disabled={italianForm.customerKind === "b2c"}
                  value={italianForm.codiceDestinatario}
                  onChange={(e) =>
                    setItalianForm((p) => ({
                      ...p,
                      codiceDestinatario: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder={italianForm.customerKind === "pa" ? "UFB234" : "0000000"}
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 font-mono text-xs uppercase text-ink disabled:bg-[#F8F7F4]"
                />
              </label>

              {italianForm.customerKind !== "pa" && (
                <label className="block">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    PEC Destinatario (se SDI 0000000)
                  </span>
                  <input
                    type="email"
                    value={italianForm.pec || ""}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, pec: e.target.value }))
                    }
                    placeholder="cliente@pec.it"
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
                  />
                </label>
              )}

              {italianForm.customerKind === "pa" && (
                <label className="flex items-center gap-2 pt-5 text-xs font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={Boolean(italianForm.splitPayment)}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, splitPayment: e.target.checked }))
                    }
                  />
                  Scissione Pagamenti PA (Split Payment &lt;S&gt;)
                </label>
              )}

              <label className="block md:col-span-2">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Indirizzo e Civico *
                </span>
                <input
                  type="text"
                  value={italianForm.indirizzo}
                  onChange={(e) =>
                    setItalianForm((p) => ({ ...p, indirizzo: e.target.value }))
                  }
                  placeholder="Via Roma, 10"
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
                />
              </label>

              <div className="grid grid-cols-4 gap-2">
                <label className="block">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    CAP *
                  </span>
                  <input
                    type="text"
                    maxLength={5}
                    value={italianForm.cap}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, cap: e.target.value.replace(/\D/g, "") }))
                    }
                    placeholder="84010"
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 font-mono text-xs text-ink"
                  />
                </label>
                <label className="block col-span-2">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    Comune *
                  </span>
                  <input
                    type="text"
                    value={italianForm.comune}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, comune: e.target.value }))
                    }
                    placeholder="San Marzano sul Sarno"
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs text-ink"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    Prov. *
                  </span>
                  <input
                    type="text"
                    maxLength={2}
                    value={italianForm.provincia}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, provincia: e.target.value.toUpperCase() }))
                    }
                    placeholder="SA"
                    className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-2 text-center font-mono text-xs uppercase text-ink"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Righe Beni & Servizi */}
          <div className="rounded-sm border border-[#E5E0D5] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#012236]">
                3. Righe Articoli / Prestazioni
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={italianForm.pricesIncludeVat}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, pricesIncludeVat: e.target.checked }))
                    }
                  />
                  Prezzi inseriti IVA inclusa (scorporo automatico)
                </label>
                <button
                  type="button"
                  onClick={handleAddItalianLine}
                  className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-[#FAF8F4] px-2.5 py-1 text-xs font-semibold text-ink hover:border-[#C5A059]"
                >
                  <Plus className="h-3.5 w-3.5 text-[#C5A059]" />
                  Aggiungi Riga
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {italianForm.lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid gap-2 rounded-sm border border-[#E5E0D5] bg-[#FAF8F4] p-2.5 md:grid-cols-12 items-end"
                >
                  <label className="block md:col-span-5">
                    <span className="mb-0.5 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                      Descrizione *
                    </span>
                    <input
                      type="text"
                      value={line.description}
                      onChange={(e) =>
                        handleItalianLineChange(idx, { description: e.target.value })
                      }
                      placeholder="Es. Bracciale Oro 18kt / Statua Lladrò"
                      className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-xs text-ink"
                    />
                  </label>
                  <label className="block md:col-span-1">
                    <span className="mb-0.5 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                      Q.tà
                    </span>
                    <input
                      type="number"
                      min="0.01"
                      step="1"
                      value={line.quantity}
                      onChange={(e) =>
                        handleItalianLineChange(idx, {
                          quantity: Math.max(0.01, Number(e.target.value) || 1),
                        })
                      }
                      className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2 font-mono text-xs text-ink"
                    />
                  </label>
                  <label className="block md:col-span-2">
                    <span className="mb-0.5 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                      {italianForm.pricesIncludeVat ? "Prezzo Lordo (€)" : "Imponibile (€)"}
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) =>
                        handleItalianLineChange(idx, {
                          unitPrice: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 font-mono text-xs font-semibold text-ink"
                    />
                  </label>
                  <label className="block md:col-span-2">
                    <span className="mb-0.5 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                      IVA %
                    </span>
                    <select
                      value={line.vatRate}
                      onChange={(e) =>
                        handleItalianLineChange(idx, { vatRate: Number(e.target.value) })
                      }
                      className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2 text-xs font-semibold text-ink"
                    >
                      <option value={22}>22% Ordinaria</option>
                      <option value={10}>10% Ridotta</option>
                      <option value={4}>4% Minima</option>
                      <option value={0}>0% Esente / Margine</option>
                    </select>
                  </label>
                  <div className="md:col-span-2 flex items-end gap-1.5">
                    {line.vatRate === 0 ? (
                      <select
                        value={line.natura || "N5"}
                        onChange={(e) =>
                          handleItalianLineChange(idx, { natura: e.target.value })
                        }
                        className="h-9 flex-1 rounded-sm border border-[#E5E0D5] bg-white px-2 text-[0.7rem] font-semibold text-ink"
                      >
                        <option value="N5">N5 — Margine / Oro usato</option>
                        <option value="N4">N4 — Esente</option>
                        <option value="N2.2">N2.2 — Non sogg.</option>
                        <option value="N3.1">N3.1 — Esportaz.</option>
                        <option value="N1">N1 — Escl. art. 15</option>
                      </select>
                    ) : (
                      <span className="h-9 flex-1 flex items-center justify-end font-mono text-xs text-graphite">
                        Netto: {formatPrice(italianTotals.lines[idx]?.netTotal ?? 0)}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={italianForm.lines.length <= 1}
                      onClick={() => handleRemoveItalianLine(idx)}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-sm border border-[#E5E0D5] bg-white text-graphite hover:text-red-700 disabled:opacity-30"
                      title="Rimuovi riga"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pagamento + Bollo + Totali */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-sm border border-[#E5E0D5] bg-[#FAF8F4] p-4 space-y-3 text-xs">
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-[#012236]">
                4. Pagamento e Bollo Virtuale
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                    Modalità Pagamento
                  </span>
                  <select
                    value={italianForm.paymentMethod}
                    onChange={(e) =>
                      setItalianForm((p) => ({
                        ...p,
                        paymentMethod: e.target.value as ItalianInvoiceInput["paymentMethod"],
                      }))
                    }
                    className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2 text-xs font-semibold text-ink"
                  >
                    <option value="MP08">MP08 — Carta / POS</option>
                    <option value="MP05">MP05 — Bonifico Bancario</option>
                    <option value="MP01">MP01 — Contanti</option>
                    <option value="MP02">MP02 — Assegno</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                    Scadenza Pagamento
                  </span>
                  <input
                    type="date"
                    value={italianForm.paymentDueDate || italianForm.invoiceDate}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, paymentDueDate: e.target.value }))
                    }
                    className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2 font-mono text-xs text-ink"
                  />
                </label>
              </div>
              {italianForm.paymentMethod === "MP05" && (
                <label className="block">
                  <span className="mb-1 block text-[0.6rem] font-bold uppercase text-graphite-soft">
                    IBAN Beneficiario Oro&amp;Co
                  </span>
                  <input
                    type="text"
                    value={italianForm.iban || OROECO_CEDENTE.iban}
                    onChange={(e) =>
                      setItalianForm((p) => ({ ...p, iban: e.target.value.toUpperCase() }))
                    }
                    className="h-9 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 font-mono text-xs uppercase text-ink"
                  />
                </label>
              )}
              <label className="flex items-center gap-2 pt-1 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={Boolean(italianForm.applyBollo)}
                  onChange={(e) =>
                    setItalianForm((p) => ({ ...p, applyBollo: e.target.checked }))
                  }
                />
                Applica Marca da Bollo virtuale 2,00 € (obbligatoria sopra 77,47 € esenti/margine)
              </label>
            </div>

            <div className="rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] p-4 flex flex-col justify-between">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="block text-[0.6rem] uppercase tracking-wider text-graphite-soft">
                    Imponibile Netto
                  </span>
                  <strong className="font-mono text-sm text-ink">
                    {formatPrice(italianTotals.totalTaxable)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[0.6rem] uppercase tracking-wider text-graphite-soft">
                    IVA Totale
                  </span>
                  <strong className="font-mono text-sm text-ink">
                    {formatPrice(italianTotals.totalVat)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[0.6rem] uppercase tracking-wider text-graphite-soft">
                    Totale Documento
                  </span>
                  <strong className="font-mono text-base font-bold text-[#012236]">
                    {formatPrice(italianTotals.totalDocument)}
                  </strong>
                </div>
              </div>
              {italianForm.applyBollo && (
                <p className="mt-1 text-[0.68rem] text-graphite">
                  Bollo virtuale dichiarato in XML: <strong>2,00 €</strong>
                </p>
              )}
              {!italianValidation.isValid && (
                <p className="mt-2 text-[0.7rem] font-semibold text-red-700">
                  {Object.values(italianValidation.errors)[0]}
                </p>
              )}
              {italianValidation.warnings.map((w) => (
                <p key={w} className="mt-1 text-[0.7rem] font-medium text-amber-800">
                  {w}
                </p>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowItalianXmlPreview((v) => !v)}
              className="inline-flex items-center gap-2 rounded-sm border border-[#E5E0D5] bg-white px-4 py-2.5 text-xs font-semibold text-ink hover:bg-[#F8F7F4]"
            >
              <Code className="h-4 w-4 text-[#C5A059]" />
              {showItalianXmlPreview
                ? "Nascondi Anteprima XML"
                : `Anteprima XML (${italianForm.customerKind === "pa" ? "FPA12" : "FPR12"})`}
            </button>

            <button
              type="submit"
              disabled={sendingItalian || !italianValidation.isValid}
              className="inline-flex items-center gap-2 rounded-sm bg-[#012236] px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-[#C5A059] transition hover:bg-[#023351] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sendingItalian ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              {sendingItalian
                ? "Trasmissione in corso…"
                : `Trasmetti ${italianForm.docType} allo SDI`}
            </button>
          </div>

          {showItalianXmlPreview && (
            <pre className="max-h-72 overflow-auto rounded-sm bg-[#012236] p-4 font-mono text-[0.7rem] leading-relaxed text-[#E6CD96]">
              {italianXmlPreview}
            </pre>
          )}
        </form>
      )}

      {/* ================================================================
          TAB 3 — NUOVA AUTOFATTURA ESTERA (TD18 / TD17 / TD19)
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
                onChange={(e) => {
                  setRcNumTouched(true);
                  setForeignForm((p) => ({ ...p, invoiceNumber: e.target.value.toUpperCase() }));
                }}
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
                Indirizzo Sede Fornitore Estero
              </span>
              <input
                type="text"
                value={foreignForm.supplierAddress || ""}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, supplierAddress: e.target.value }))
                }
                placeholder="es. Saaruferstraße"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  CAP Estero
                </span>
                <input
                  type="text"
                  maxLength={10}
                  value={foreignForm.supplierPostalCode || ""}
                  onChange={(e) =>
                    setForeignForm((p) => ({ ...p, supplierPostalCode: e.target.value }))
                  }
                  placeholder="66693"
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 font-mono text-xs text-ink"
                />
              </label>
              <label className="block col-span-2">
                <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Città / Località Estera
                </span>
                <input
                  type="text"
                  value={foreignForm.supplierCity || ""}
                  onChange={(e) =>
                    setForeignForm((p) => ({ ...p, supplierCity: e.target.value }))
                  }
                  placeholder="es. Mettlach"
                  className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                Causale (opz.)
              </span>
              <input
                type="text"
                value={foreignForm.causale || ""}
                onChange={(e) =>
                  setForeignForm((p) => ({ ...p, causale: e.target.value }))
                }
                placeholder="es. Integrazione / Nota credito effettiva"
                className="h-10 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 text-xs text-ink"
              />
            </label>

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
                  onChange={(e) => {
                    const rate = Number(e.target.value);
                    setForeignForm((p) => ({
                      ...p,
                      vatRate: rate,
                      natura: rate === 0 ? p.natura || "N3.6" : "",
                    }));
                  }}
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
