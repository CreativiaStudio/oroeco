"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  Banknote,
  BarChart3,
  Barcode,
  Boxes,
  Building2,
  Calculator,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Coins,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  History,
  Images,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Minus,
  Package,
  Pencil,
  PlugZap,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  ScrollText,
  Search,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  ThumbsDown,
  ThumbsUp,
  Truck,
  Upload,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { SmartImage } from "@/components/ui/SmartImage";
import { ProductInspectorModal } from "@/components/admin/ProductInspectorModal";
import { JewelryLabelPrinterModal } from "@/components/admin/JewelryLabelPrinterModal";
import { SupplierInvoiceStagingSection } from "@/components/admin/SupplierInvoiceStagingSection";
import { AdminSdiBillingHub } from "@/components/admin/AdminSdiBillingHub";
import { AdminCrmSection } from "@/components/admin/AdminCrmSection";
import { AdminAnalyticsSection } from "@/components/admin/AdminAnalyticsSection";
import { AdminBillingConnectionSection } from "@/components/admin/AdminBillingConnectionSection";
import { MediaLibrary } from "@/components/admin/MediaLibrary";
import { getAllBrands, getAllProducts } from "@/lib/catalog";
import { matchesProductSearch } from "@/lib/search";
import { cn, formatPrice } from "@/lib/utils";
import { getProductVariants, hasProductVariants } from "@/lib/variants";
import { useInventoryStore } from "@/store/useInventoryStore";
import type {
  CassaOperator,
  InventoryMovementType,
  InventoryTransaction,
} from "@/types/cassa";
import type { Product, ProductCategory } from "@/types/product";

/* ==========================================================================
   GESTIONALE ORO&CO — Dashboard `/admin`
   Palette dedicata: sfondo #F8F7F4, card #FFFFFF, bordi #E5E0D5,
   sidebar/topbar blu ORO&CO #012236, accenti oro #C5A059.
   Nessuna connessione a database esterni: solo catalogo locale + store Zustand.
   ========================================================================== */

type AdminSection =
  | "overview"
  | "analytics"
  | "inventory"
  | "media"
  | "invoices"
  | "orders"
  | "crm"
  | "billing_connection"
  | "audit";

interface SectionDef {
  id: AdminSection;
  label: string;
  caption: string;
  icon: LucideIcon;
}

const SECTIONS: SectionDef[] = [
  {
    id: "overview",
    label: "Panoramica & KPI",
    caption: "Stato gioielleria in tempo reale",
    icon: LayoutDashboard,
  },
  {
    id: "analytics",
    label: "Statistiche & Traffico",
    caption: "Visite, funnel e carrelli abbandonati",
    icon: BarChart3,
  },
  {
    id: "inventory",
    label: "Magazzino & Catalogo",
    caption: "Giacenze, prezzi e rettifiche",
    icon: Package,
  },
  {
    id: "media",
    label: "Libreria Media",
    caption: "Archivio foto & video",
    icon: Images,
  },
  {
    id: "invoices",
    label: "Fatture SDI & Fornitori",
    caption: "Ciclo passivo e attivo",
    icon: FileText,
  },
  {
    id: "orders",
    label: "Ordini & Spedizioni",
    caption: "E-commerce e portavalori",
    icon: ShoppingCart,
  },
  {
    id: "crm",
    label: "CRM Clienti",
    caption: "Acquisti, banco e appuntamenti",
    icon: Users,
  },
  {
    id: "billing_connection",
    label: "Connessione Fatturazione & Cassa",
    caption: "SDI, Cassa Aura RT e Pistola",
    icon: PlugZap,
  },
  {
    id: "audit",
    label: "Scatola Nera & Operatori",
    caption: "Registro movimenti",
    icon: ScrollText,
  },
];

/* --------------------------------------------------------------------------
   Etichette e metadati di dominio (locali, nessuna fonte esterna)
   -------------------------------------------------------------------------- */

const CATEGORY_FILTERS: { id: "all" | ProductCategory; label: string }[] = [
  { id: "all", label: "Tutte le categorie" },
  { id: "gioielli", label: "Gioielli" },
  { id: "orologi", label: "Orologi" },
  { id: "accessori", label: "Accessori" },
  { id: "casa", label: "Casa" },
  { id: "natale", label: "Natale" },
];

const OPERATOR_FILTERS: ("Tutti" | CassaOperator)[] = [
  "Tutti",
  "Renato",
  "Patrizia",
  "Chiara",
];

const MOVEMENT_META: Record<
  InventoryMovementType,
  { label: string; tone: "sale" | "load" | "adjust"; description: string }
> = {
  pos_instore_sale: {
    label: "Vendita Banco POS",
    tone: "sale",
    description: "Scontrino registrato al banco cassa",
  },
  ecom_online_sale: {
    label: "Vendita E-Commerce",
    tone: "sale",
    description: "Ordine evaso dallo storefront online",
  },
  restock: {
    label: "Carico Merce",
    tone: "load",
    description: "Riassortimento da fornitore o rettifica positiva",
  },
  manual_adjustment: {
    label: "Rettifica Manuale",
    tone: "adjust",
    description: "Adeguamento inventario operatore",
  },
  return_restock: {
    label: "Reso a Magazzino",
    tone: "load",
    description: "Rientro articolo integro in giacenza",
  },
  return_damaged: {
    label: "Reso Danneggiato",
    tone: "sale",
    description: "Articolo non rivendibile rimosso dal disponibile",
  },
};

/* --------------------------------------------------------------------------
   Tipi dati reali caricati dal database per fatture e ordini
   -------------------------------------------------------------------------- */

interface RealPassiveInvoice {
  id: string;
  docNumber: string;
  supplier: string;
  brand: string;
  date: string;
  updatedExistingCount: number;
  insertedNewCount: number;
  totalUnitsAdded: number;
  operator: string;
}

interface RealActiveInvoice {
  id: string;
  number: string;
  date: string;
  customer: string;
  recipient: string;
  total: number;
  sdiStatus: string;
}

type OrderStatus = "Da Spedire" | "Ritiro in Gioielleria" | "Consegnato";

interface RealOrder {
  id: string;
  saleNumber: string;
  date: string;
  customer: string;
  city: string;
  amount: number;
  items: number;
  productSummary: string;
  status: OrderStatus;
  paymentMethod: string;
}

/* --------------------------------------------------------------------------
   Utility di formattazione
   -------------------------------------------------------------------------- */

const VAT_RATE = 0.22;

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

/* --------------------------------------------------------------------------
   Micro-componenti di presentazione
   -------------------------------------------------------------------------- */

function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-sm border border-[#E5E0D5] bg-white shadow-[0_18px_44px_-38px_rgba(10,10,10,0.55)]",
        className,
      )}
    >
      {children}
    </section>
  );
}

function CardHeader({
  icon: Icon,
  title,
  caption,
  action,
}: {
  icon: LucideIcon;
  title: string;
  caption?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] px-5 py-4">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-sm bg-[#012236] text-[#C5A059]">
          <Icon className="h-4 w-4" strokeWidth={2} />
        </span>
        <div>
          <h2 className="font-serif text-lg font-semibold leading-tight text-ink">
            {title}
          </h2>
          {caption ? (
            <p className="text-[0.68rem] uppercase tracking-[0.14em] text-graphite-soft">
              {caption}
            </p>
          ) : null}
        </div>
      </div>
      {action}
    </div>
  );
}

function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  trend,
}: {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  trend?: string;
}) {
  return (
    <article className="rounded-sm border border-[#E5E0D5] bg-white p-5 shadow-[0_18px_44px_-38px_rgba(10,10,10,0.55)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
          {label}
        </p>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-sm bg-[#F8F7F4] text-[#C5A059]">
          <Icon className="h-4 w-4" strokeWidth={2} />
        </span>
      </div>
      <p className="mt-3 font-serif text-3xl font-bold leading-none text-ink">
        {value}
      </p>
      <p className="mt-2 text-xs text-graphite">{hint}</p>
      {trend ? (
        <p className="mt-3 inline-flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-[#C5A059]">
          <Sparkles className="h-3 w-3" />
          {trend}
        </p>
      ) : null}
    </article>
  );
}

function StockBadge({ quantity }: { quantity: number }) {
  if (quantity <= 0) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[0.58rem] font-bold uppercase tracking-wider text-red-700">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
        Esaurito
      </span>
    );
  }
  if (quantity === 1) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[0.58rem] font-bold uppercase tracking-wider text-amber-700">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
        Ultimo Pz
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[0.58rem] font-bold uppercase tracking-wider text-emerald-700">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
      Disponibile
    </span>
  );
}

function MovementBadge({ type }: { type: InventoryMovementType }) {
  const meta = MOVEMENT_META[type];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-wider",
        meta.tone === "sale" && "bg-red-50 text-red-700",
        meta.tone === "load" && "bg-emerald-50 text-emerald-700",
        meta.tone === "adjust" && "bg-[#F8F7F4] text-graphite",
      )}
    >
      {meta.label}
    </span>
  );
}

function LiveDot({ tone = "green" }: { tone?: "green" | "amber" | "offline" }) {
  if (tone === "offline") {
    return (
      <span className="relative flex h-2 w-2">
        <span className="relative inline-flex h-2 w-2 rounded-full bg-slate-400" />
      </span>
    );
  }
  return (
    <span className="relative flex h-2 w-2">
      <span
        className={cn(
          "absolute inline-flex h-full w-full animate-ping rounded-full opacity-60",
          tone === "green" ? "bg-emerald-400" : "bg-amber-400",
        )}
      />
      <span
        className={cn(
          "relative inline-flex h-2 w-2 rounded-full",
          tone === "green" ? "bg-emerald-500" : "bg-amber-500",
        )}
      />
    </span>
  );
}

function EmptyRow({ colSpan, message }: { colSpan: number; message: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-5 py-10 text-center text-sm text-graphite-soft">
        {message}
      </td>
    </tr>
  );
}

interface IndexedProductEntry {
  product: Product;
  normBrandSlug: string;
  normBrandName: string;
  variantsCount: number;
  searchOptions: {
    extraText: string[];
    variantCodes: Array<string | null | undefined>;
  };
}

function normalizeBrandToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "")
    .replace(/[^a-z0-9]/g, "");
}

interface InventoryProductRowProps {
  product: Product;
  quantity: number;
  variantsCount: number;
  isSelected: boolean;
  isProcessing: boolean;
  isStockUpdating: boolean;
  onInspect: (product: Product) => void;
  onToggleSelect: (id: string) => void;
  onAdjustStock: (product: Product, delta: number) => void;
  onToggleVisibility: (product: Product) => void;
  onPrintLabel: (product: Product) => void;
}

const InventoryProductRow = memo(function InventoryProductRow({
  product,
  quantity,
  variantsCount,
  isSelected,
  isProcessing,
  isStockUpdating,
  onInspect,
  onToggleSelect,
  onAdjustStock,
  onToggleVisibility,
  onPrintLabel,
}: InventoryProductRowProps) {
  const isApproved = product.approvalStatus === "approved";

  return (
    <tr
      onClick={() => onInspect(product)}
      className={cn(
        "cursor-pointer align-middle transition-colors hover:bg-[#F8F7F4]/90",
        isSelected
          ? "bg-[#C5A059]/15 hover:bg-[#C5A059]/20"
          : !isApproved && "bg-amber-50/15",
      )}
    >
      <td className="w-9 px-2 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(product.id)}
          aria-label={`Seleziona ${product.name}`}
          className="h-4 w-4 rounded border-gray-300 text-gold focus:ring-gold cursor-pointer accent-[#C5A059]"
        />
      </td>
      <td className="px-2.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {product.images && product.images[0] ? (
            <SmartImage
              src={product.images[0]}
              alt={product.name}
              sizes="80px"
              className="h-10 w-10 shrink-0 rounded-sm border border-[#E5E0D5] object-cover"
            />
          ) : (
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-dashed border-[#E5E0D5] bg-pearl text-graphite-soft"
              title="Articolo solo cassa banco"
            >
              <Store className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <span className="block truncate text-[0.58rem] font-bold uppercase tracking-[0.12em] text-[#C5A059]">
              {product.brand} · {product.subcategoryLabel}
            </span>
            <span className="block truncate font-medium text-ink" title={product.name}>
              {product.name}
            </span>
            {variantsCount > 0 && (
              <span className="mt-0.5 inline-flex items-center rounded-sm bg-[#F7F3EC] border border-[#E5E0D5] px-1.5 py-0.5 text-[0.55rem] font-bold uppercase tracking-wider text-[#8a795d]">
                {variantsCount} varianti
              </span>
            )}
          </div>
        </div>
      </td>
      <td className="px-2 py-2.5">
        <span className="block truncate font-mono text-[0.68rem] text-graphite" title={`SKU: ${product.sku}`}>
          SKU: {product.sku}
        </span>
        <span className="flex items-center gap-1 font-mono text-[0.64rem] text-graphite-soft" title={product.barcode}>
          <Barcode className="h-3 w-3 shrink-0" />
          <span className="truncate">{product.barcode}</span>
        </span>
        {product.supplierName && (
          <span className="block truncate text-[0.6rem] text-graphite-soft" title={product.supplierName}>
            {product.supplierName}
          </span>
        )}
      </td>
      <td className="px-2 py-2.5 whitespace-nowrap">
        {product.supplierCost ? (
          <div>
            <span className="block font-mono text-xs font-semibold text-graphite">
              {formatPrice(product.supplierCost)}
            </span>
            <span className="block text-[0.6rem] text-graphite-soft">
              Ric. {product.markupMultiplier ? `${product.markupMultiplier}x` : "2.2x"}
            </span>
          </div>
        ) : (
          <span className="text-xs text-graphite-soft">—</span>
        )}
      </td>
      <td className="px-2 py-2.5 text-right whitespace-nowrap font-serif font-semibold text-ink">
        {formatPrice(product.price)}
      </td>
      <td className="px-2 py-2.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-col items-center gap-1">
          <StockBadge quantity={quantity} />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onAdjustStock(product, -1)}
              disabled={quantity <= 0 || isStockUpdating}
              className="h-5 w-5 rounded border border-[#E5E0D5] bg-white text-[0.65rem] font-bold text-graphite hover:text-red-600 disabled:opacity-30 cursor-pointer"
              title="-1 Scarico"
            >
              -
            </button>
            <span className="font-mono text-xs font-semibold text-ink min-w-[20px]">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => onAdjustStock(product, 1)}
              disabled={isStockUpdating}
              className="h-5 w-5 rounded border border-emerald-200 bg-emerald-50 text-[0.65rem] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-30 cursor-pointer"
              title="+1 Carico"
            >
              +
            </button>
          </div>
        </div>
      </td>
      <td className="px-2 py-2.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => onToggleVisibility(product)}
            disabled={isProcessing}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.66rem] font-semibold transition-all shadow-xs cursor-pointer",
              isApproved
                ? "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                : "border border-gray-300 bg-gray-50 text-gray-600 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800",
            )}
            title={
              isApproved
                ? "Attualmente ONLINE sul sito. Clicca per togliere dal sito e renderlo SOLO CASSA."
                : "Attualmente SOLO CASSA (nascosto dal web). Clicca per PUBBLICARE online sull'e-commerce."
            }
          >
            {isApproved ? (
              <>
                <Eye className="h-3 w-3 text-emerald-600" />
                <span>Online</span>
              </>
            ) : (
              <>
                <EyeOff className="h-3 w-3 text-gray-400" />
                <span>Solo Cassa</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onInspect(product)}
            className="inline-flex h-6 w-6 xl:h-7 xl:w-7 items-center justify-center rounded-sm border border-[#E5E0D5] bg-white text-graphite transition-colors hover:border-[#C5A059] hover:text-[#C5A059] cursor-pointer"
            title="Modifica dettagli, prezzi e attributi"
          >
            <Pencil className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => onPrintLabel(product)}
            className="inline-flex h-6 w-6 xl:h-7 xl:w-7 items-center justify-center rounded-sm border border-[#E5E0D5] bg-white text-graphite transition-colors hover:border-[#012236] hover:text-[#012236] cursor-pointer"
            title="Stampa etichetta gioiello / barcode"
          >
            <Printer className="h-3 w-3" />
          </button>
        </div>
      </td>
    </tr>
  );
});

/* ==========================================================================
   Componente principale
   ========================================================================== */

export function AdminDashboard() {
  const [activeSection, setActiveSection] = useState<AdminSection>("overview");
  const [mounted, setMounted] = useState(false);

  // Store giacenze locale usato solo per eventuale fallback di emergenza
  const stocks = useInventoryStore((state) => state.stocks);

  useEffect(() => setMounted(true), []);

  // Dati deterministici da catalogo locale (usato solo se DB irraggiungibile)
  const products = useMemo(() => getAllProducts(), []);
  const brands = useMemo(() => getAllBrands(), []);

  // Prodotti & movimenti reali dal Database + Workflow Approvazioni Renato
  const [dbProducts, setDbProducts] = useState<Product[]>([]);
  const [dbTransactions, setDbTransactions] = useState<InventoryTransaction[]>([]);
  const [hasLoadedDbTransactions, setHasLoadedDbTransactions] = useState(false);
  const [loadingDb, setLoadingDb] = useState(false);

  const liveStocks = mounted ? stocks : null;
  const liveTransactions: InventoryTransaction[] = hasLoadedDbTransactions
    ? dbTransactions
    : [];
  const [approvalTab, setApprovalTab] = useState<"all" | "online" | "cassa_only">("all");
  const [approvingIds, setApprovingIds] = useState<string[]>([]);
  const [stockUpdatingIds, setStockUpdatingIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [labelPrinterProducts, setLabelPrinterProducts] = useState<Product[] | null>(null);
  const [inventoryError, setInventoryError] = useState<string | null>(null);

  const showInventoryNotice = (msg: string) => {
    setInventoryError(null);
    setInventoryNotice(msg);
  };

  const showInventoryError = (msg: string) => {
    setInventoryNotice(null);
    setInventoryError(msg);
  };

  const refreshDbTransactions = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/products?only=transactions", {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.transactions)) {
        setDbTransactions(data.transactions);
        setHasLoadedDbTransactions(true);
      }
    } catch {
      // Silenzioso: non interrompe l'azione principale
    }
  }, []);

  // Caricamento asincrono prodotti reali e movimenti da Supabase
  const loadDbProducts = () => {
    setLoadingDb(true);
    fetch("/api/admin/products?include=transactions", { cache: "no-store" })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.success) {
          throw new Error(data.error || `Errore caricamento catalogo (${r.status})`);
        }
        if (Array.isArray(data.products)) {
          setDbProducts(data.products);
        }
        if (Array.isArray(data.transactions)) {
          setDbTransactions(data.transactions);
          setHasLoadedDbTransactions(true);
        }
      })
      .catch((err) => {
        console.warn("Fallback catalogo locale:", err);
        showInventoryError(`Impossibile sincronizzare con il database: ${err?.message || "errore di rete"}`);
      })
      .finally(() => setLoadingDb(false));
  };

  useEffect(() => {
    loadDbProducts();
  }, []);

  // Usa prodotti da Supabase se disponibili, altrimenti fallback locale
  const allProducts = dbProducts.length > 0 ? dbProducts : products;

  const stockFor = useCallback(
    (product: Product): number => {
      if (dbProducts.length > 0) {
        return product.stockQuantity;
      }
      if (liveStocks && typeof liveStocks[product.id] === "number") {
        return liveStocks[product.id];
      }
      return product.stockQuantity;
    },
    [dbProducts.length, liveStocks],
  );

  /* -------------------------- Sezione: Panoramica ------------------------- */

  const kpi = useMemo(() => {
    let totalValue = 0;
    let onlineValue = 0;
    let offlineValue = 0;
    let totalPieces = 0;
    let outOfStock = 0;
    let lowStock = 0;
    const usingDb = dbProducts.length > 0;
    for (const product of allProducts) {
      const quantity = usingDb
        ? product.stockQuantity
        : liveStocks && typeof liveStocks[product.id] === "number"
          ? liveStocks[product.id]
          : product.stockQuantity;
      const lineValue = product.price * quantity;
      totalValue += lineValue;
      if (product.approvalStatus === "approved") {
        onlineValue += lineValue;
      } else {
        offlineValue += lineValue;
      }
      totalPieces += quantity;
      if (quantity <= 0) outOfStock += 1;
      else if (quantity === 1) lowStock += 1;
    }
    return { totalValue, onlineValue, offlineValue, totalPieces, outOfStock, lowStock };
  }, [allProducts, dbProducts.length, liveStocks]);

  const todayMovements = useMemo(() => {
    const today = new Date().toDateString();
    return liveTransactions.filter(
      (tx) => new Date(tx.timestamp).toDateString() === today,
    ).length;
  }, [liveTransactions]);

  const recentTransactions = liveTransactions.slice(0, 6);

  /* -------------------------- Sezione: Magazzino -------------------------- */

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [categoryFilter, setCategoryFilter] = useState<"all" | ProductCategory>("all");
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [priceSort, setPriceSort] = useState<"default" | "price_asc" | "price_desc">("default");
  const [minPriceFilter, setMinPriceFilter] = useState("");
  const [maxPriceFilter, setMaxPriceFilter] = useState("");
  const deferredMinPrice = useDeferredValue(minPriceFilter);
  const deferredMaxPrice = useDeferredValue(maxPriceFilter);
  const [inventoryPage, setInventoryPage] = useState(1);
  const [inventoryPageSize, setInventoryPageSize] = useState(50);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);

  const cyclePriceSort = () => {
    setPriceSort((prev) =>
      prev === "default" ? "price_asc" : prev === "price_asc" ? "price_desc" : "default",
    );
  };

  // Conteggi Canale E-Commerce vs Solo Cassa
  const onlineCount = useMemo(
    () => allProducts.filter((p) => p.approvalStatus === "approved").length,
    [allProducts]
  );
  const cassaOnlyCount = useMemo(
    () => allProducts.filter((p) => p.approvalStatus !== "approved").length,
    [allProducts]
  );

  // Marchi disponibili nel backend (tutti i marchi censiti + eventuali marchi da Supabase)
  const availableBrands = useMemo(() => {
    const countsBySlug: Record<string, number> = {};
    const countsByName: Record<string, number> = {};
    const extraBrands = new Map<string, string>();

    allProducts.forEach((p) => {
      if (p.brandSlug) countsBySlug[p.brandSlug] = (countsBySlug[p.brandSlug] || 0) + 1;
      if (p.brand) {
        countsByName[p.brand.toLowerCase()] = (countsByName[p.brand.toLowerCase()] || 0) + 1;
        if (p.brandSlug) extraBrands.set(p.brandSlug, p.brand);
      }
    });

    const knownSlugs = new Set<string>();
    const list = brands.map((b) => {
      knownSlugs.add(b.slug);
      const cSlug = countsBySlug[b.slug] || 0;
      const cName = countsByName[b.name.toLowerCase()] || 0;
      return {
        id: b.id,
        slug: b.slug,
        name: b.name,
        count: Math.max(cSlug, cName),
      };
    });

    for (const [slug, name] of extraBrands.entries()) {
      if (!knownSlugs.has(slug)) {
        const cSlug = countsBySlug[slug] || 0;
        const cName = countsByName[name.toLowerCase()] || 0;
        list.push({
          id: `db-${slug}`,
          slug,
          name,
          count: Math.max(cSlug, cName),
        });
      }
    }

    return list.sort((a, b) => a.name.localeCompare(b.name, "it"));
  }, [allProducts, brands]);

  // Pre-indicizzazione una tantum del catalogo per filtraggio istantaneo a ogni tasto
  const indexedProducts = useMemo<IndexedProductEntry[]>(() => {
    return allProducts.map((product) => {
      const variants = getProductVariants(product);
      const priceFixed = product.price.toFixed(2);
      const priceComma = priceFixed.replace(".", ",");
      const priceRaw = String(product.price);
      const priceRawComma = priceRaw.replace(".", ",");
      return {
        product,
        normBrandSlug: normalizeBrandToken(product.brandSlug || ""),
        normBrandName: normalizeBrandToken(product.brand || ""),
        variantsCount: variants.length,
        searchOptions: {
          extraText: [
            priceFixed,
            priceComma,
            priceRaw,
            priceRawComma,
            ...variants.map((v) => v.label),
          ],
          variantCodes: variants.map((v) => v.barcode),
        },
      };
    });
  }, [allProducts]);

  const filteredEntries = useMemo(() => {
    const rawQuery = deferredQuery.trim();
    const needle = rawQuery.toLowerCase();
    const minVal = deferredMinPrice.trim()
      ? Number.parseFloat(deferredMinPrice.replace(",", "."))
      : Number.NaN;
    const maxVal = deferredMaxPrice.trim()
      ? Number.parseFloat(deferredMaxPrice.replace(",", "."))
      : Number.NaN;
    const normFilter = brandFilter !== "all" ? normalizeBrandToken(brandFilter) : "";

    const filtered = indexedProducts.filter((entry) => {
      const { product } = entry;
      if (approvalTab === "online" && product.approvalStatus !== "approved") return false;
      if (approvalTab === "cassa_only" && product.approvalStatus === "approved") return false;
      if (categoryFilter !== "all" && product.category !== categoryFilter) return false;
      if (brandFilter !== "all") {
        const matches =
          product.brandSlug === brandFilter ||
          product.brand === brandFilter ||
          entry.normBrandSlug === normFilter ||
          entry.normBrandName === normFilter;
        if (!matches) return false;
      }
      if (Number.isFinite(minVal) && product.price < minVal) return false;
      if (Number.isFinite(maxVal) && product.price > maxVal) return false;
      if (!needle) return true;
      return matchesProductSearch(product, rawQuery, entry.searchOptions);
    });

    if (priceSort === "price_asc") {
      return [...filtered].sort((a, b) => a.product.price - b.product.price);
    }
    if (priceSort === "price_desc") {
      return [...filtered].sort((a, b) => b.product.price - a.product.price);
    }
    return filtered;
  }, [
    indexedProducts,
    deferredQuery,
    categoryFilter,
    brandFilter,
    approvalTab,
    deferredMinPrice,
    deferredMaxPrice,
    priceSort,
  ]);

  const filteredProducts = useMemo(
    () => filteredEntries.map((entry) => entry.product),
    [filteredEntries],
  );

  // Reset pagina corrente al cambio di filtri, ricerca o ordinamento
  useEffect(() => {
    setInventoryPage(1);
  }, [query, categoryFilter, brandFilter, approvalTab, minPriceFilter, maxPriceFilter, priceSort, inventoryPageSize]);

  const totalInventoryPages = Math.max(1, Math.ceil(filteredEntries.length / inventoryPageSize));
  const safeInventoryPage = Math.min(inventoryPage, totalInventoryPages);
  const pageStartIndex = (safeInventoryPage - 1) * inventoryPageSize;
  const paginatedEntries = useMemo(
    () => filteredEntries.slice(pageStartIndex, pageStartIndex + inventoryPageSize),
    [filteredEntries, pageStartIndex, inventoryPageSize],
  );
  const pageEndIndex = Math.min(filteredEntries.length, pageStartIndex + paginatedEntries.length);

  // Selezione multipla per modifiche massive (es. 30 prodotti in Solo Cassa)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchProcessing, setBatchProcessing] = useState(false);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const approvingIdSet = useMemo(() => new Set(approvingIds), [approvingIds]);
  const stockUpdatingIdSet = useMemo(() => new Set(stockUpdatingIds), [stockUpdatingIds]);
  const stockUpdatingIdSetRef = useRef(stockUpdatingIdSet);
  stockUpdatingIdSetRef.current = stockUpdatingIdSet;
  const stockForRef = useRef(stockFor);
  stockForRef.current = stockFor;

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }, []);

  const allPageSelected =
    paginatedEntries.length > 0 &&
    paginatedEntries.every((entry) => selectedIdSet.has(entry.product.id));

  const handleToggleSelectPage = useCallback(() => {
    const pageIds = paginatedEntries.map((entry) => entry.product.id);
    if (allPageSelected) {
      const pageSet = new Set(pageIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  }, [paginatedEntries, allPageSelected]);

  const handleSelectAllFiltered = useCallback(() => {
    setSelectedIds(filteredProducts.map((p) => p.id));
  }, [filteredProducts]);

  const handleBatchSetStatus = async (status: "approved" | "rejected") => {
    if (selectedIds.length === 0) return;
    setBatchProcessing(true);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "batch_update_status",
          ids: selectedIds,
          status,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setDbProducts((prev) =>
          prev.map((p) =>
            selectedIds.includes(p.id) ? { ...p, approvalStatus: status } : p
          )
        );
        const label =
          status === "approved"
            ? "ONLINE sull'e-commerce"
            : "in SOLO CASSA (rimossi dal sito web)";
        showInventoryNotice(
          `✓ ${selectedIds.length} prodotti impostati con successo su ${label}!`
        );
        setSelectedIds([]);
      } else {
        showInventoryError(`Errore modifica massiva: ${data.error || `HTTP ${res.status}`}`);
      }
    } catch (e: any) {
      showInventoryError(`Errore modifica massiva: ${e.message}`);
    } finally {
      setBatchProcessing(false);
    }
  };

  // Handler toggle visibilità 1-click (Online E-Commerce ↔ Solo Cassa Banco)
  const handleToggleVisibility = useCallback(async (product: Product) => {
    const isCurrentlyOnline = product.approvalStatus === "approved";
    const nextStatus = isCurrentlyOnline ? "rejected" : "approved";

    setApprovingIds((prev) => [...prev, product.id]);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_approval", id: product.id, status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setDbProducts((prev) =>
          prev.map((p) => (p.id === product.id ? { ...p, approvalStatus: nextStatus } : p))
        );
        if (nextStatus === "approved") {
          showInventoryNotice(`Prodotto "${product.name}" ora ONLINE sull'e-commerce!`);
        } else {
          showInventoryNotice(`Prodotto "${product.name}" rimosso dal sito: ora è SOLO CASSA (disponibile per cassa Aura RT).`);
        }
      } else {
        showInventoryError(`Errore cambio visibilità per "${product.name}": ${data.error || `HTTP ${res.status}`}`);
      }
    } catch (e: any) {
      showInventoryError(`Errore cambio visibilità: ${e.message}`);
    } finally {
      setApprovingIds((prev) => prev.filter((id) => id !== product.id));
    }
  }, []);

  // Handler approvazione singolo
  const handleApproveProduct = async (product: Product) => {
    setApprovingIds((prev) => [...prev, product.id]);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_approval", id: product.id, status: "approved" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setDbProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, approvalStatus: "approved" } : p))
      );
      showInventoryNotice(`Prodotto "${product.name}" approvato! Ora è visibile nello storefront.`);
    } catch (e: any) {
      showInventoryError(`Errore approvazione: ${e.message}`);
      throw e;
    } finally {
      setApprovingIds((prev) => prev.filter((id) => id !== product.id));
    }
  };

  // Handler rifiuto singolo
  const handleRejectProduct = async (product: Product) => {
    setApprovingIds((prev) => [...prev, product.id]);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_approval", id: product.id, status: "rejected" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setDbProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, approvalStatus: "rejected" } : p))
      );
      showInventoryNotice(`Prodotto "${product.name}" impostato su Solo Cassa.`);
    } catch (e: any) {
      showInventoryError(`Errore impostazione Solo Cassa: ${e.message}`);
      throw e;
    } finally {
      setApprovingIds((prev) => prev.filter((id) => id !== product.id));
    }
  };

  // Handler approvazione massiva
  const handleBulkApproveFiltered = async () => {
    const idsToApprove = filteredProducts
      .filter((p) => p.approvalStatus !== "approved")
      .map((p) => p.id);

    if (idsToApprove.length === 0) return;

    setBulkApproving(true);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "batch_approve", ids: idsToApprove }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const approvedSet = new Set(idsToApprove);
        setDbProducts((prev) =>
          prev.map((p) => (approvedSet.has(p.id) ? { ...p, approvalStatus: "approved" } : p))
        );
        showInventoryNotice(`${idsToApprove.length} prodotti approvati in blocco con successo!`);
      } else {
        showInventoryError(`Errore approvazione massiva: ${data.error || `HTTP ${res.status}`}`);
      }
    } catch (e: any) {
      showInventoryError(`Errore approvazione massiva: ${e.message}`);
    } finally {
      setBulkApproving(false);
    }
  };

  // Modale Dettagli & Ispezione Prodotto per Renato
  const [inspectingProduct, setInspectingProduct] = useState<Product | null>(null);
  const [isModalProcessing, setIsModalProcessing] = useState(false);

  const handleSaveProductDetails = async (updated: Product) => {
    setIsModalProcessing(true);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_details",
          id: updated.id,
          updates: {
            name: updated.name,
            category: updated.category,
            subcategory: updated.subcategory,
            subcategoryLabel: updated.subcategoryLabel,
            price: updated.price,
            supplierCost: updated.supplierCost,
            markupMultiplier: updated.markupMultiplier,
            stockQuantity: updated.stockQuantity,
            description: updated.description,
            shortDescription: updated.shortDescription,
            barcode: updated.barcode,
            sku: updated.sku,
            images: updated.images,
            attributes: updated.attributes,
            tags: updated.tags,
            approvalStatus: updated.approvalStatus,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const savedRow = data.product;
      const normalizedUpdated: Product = {
        ...updated,
        ...(savedRow
          ? {
              subcategory: savedRow.subcategory ?? updated.subcategory,
              subcategoryLabel:
                savedRow.subcategory_label ?? updated.subcategoryLabel,
              attributes: savedRow.attributes ?? updated.attributes,
              tags: Array.isArray(savedRow.tags) ? savedRow.tags : updated.tags,
            }
          : {}),
        inStock: updated.stockQuantity > 0,
      };
      setDbProducts((prev) =>
        prev.map((p) => (p.id === updated.id ? normalizedUpdated : p))
      );
      setInspectingProduct(normalizedUpdated);
      showInventoryNotice(`Prodotto "${updated.name}" salvato con successo!`);
      void refreshDbTransactions();
    } catch (e: any) {
      const msg = e?.message || "Errore sconosciuto";
      showInventoryError(`Errore salvataggio "${updated.name}": ${msg}`);
      throw new Error(msg);
    } finally {
      setIsModalProcessing(false);
    }
  };

  const handleApproveFromModal = async (productToApprove: Product) => {
    setIsModalProcessing(true);
    try {
      await handleSaveProductDetails(productToApprove);
      setInspectingProduct(null);
      showInventoryNotice(`Prodotto "${productToApprove.name}" pubblicato online!`);
    } finally {
      setIsModalProcessing(false);
    }
  };

  const handleRejectFromModal = async (productToReject: Product) => {
    setIsModalProcessing(true);
    try {
      await handleSaveProductDetails(productToReject);
      setInspectingProduct(null);
      showInventoryNotice(`Prodotto "${productToReject.name}" impostato su Solo Cassa.`);
    } finally {
      setIsModalProcessing(false);
    }
  };

  const handleAdjustStock = useCallback(async (product: Product, delta: number) => {
    if (stockUpdatingIdSetRef.current.has(product.id)) return;
    if (hasProductVariants(product)) {
      setInspectingProduct(product);
      showInventoryNotice(
        `Questo articolo ha più varianti: imposta le quantità per singolo modello nella scheda aperta.`,
      );
      return;
    }
    const currentQty = stockForRef.current(product);
    if (delta < 0 && currentQty <= 0) {
      showInventoryNotice(
        `Impossibile scaricare ${product.name}: giacenza già a zero.`,
      );
      return;
    }
    const nextQty = Math.max(0, currentQty + delta);

    setStockUpdatingIds((prev) => [...prev, product.id]);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_details",
          id: product.id,
          updates: { stockQuantity: nextQty },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setDbProducts((prev) =>
          prev.map((p) =>
            p.id === product.id
              ? { ...p, stockQuantity: nextQty, inStock: nextQty > 0 }
              : p
          )
        );
        showInventoryNotice(
          `${delta > 0 ? "+1 pz caricato" : "-1 pz scaricato"} su ${product.name} → nuova giacenza: ${nextQty} pz (salvato su DB).`
        );
        void refreshDbTransactions();
      } else {
        showInventoryError(
          `Errore aggiornamento giacenza "${product.name}": ${data.error || `HTTP ${res.status}`}`
        );
      }
    } catch (e: any) {
      showInventoryError(`Errore aggiornamento giacenza: ${e.message}`);
    } finally {
      setStockUpdatingIds((prev) => prev.filter((id) => id !== product.id));
    }
  }, [refreshDbTransactions]);

  const handlePrintSingleLabel = useCallback((product: Product) => {
    setLabelPrinterProducts([product]);
  }, []);

  /* -------------------------- Sezione: Fatture & Ordini Reali --------------- */

  const [passiveInvoices, setPassiveInvoices] = useState<RealPassiveInvoice[]>([]);
  const [activeInvoices, setActiveInvoices] = useState<RealActiveInvoice[]>([]);
  const [stagedFromSdi, setStagedFromSdi] = useState<{
    xml: string;
    label?: string;
    requestId: number;
  } | null>(null);
  const [sdiConnection, setSdiConnection] = useState<{
    configured: boolean;
    mode: "test" | "prod";
    codiceDestinatario: string;
  } | null>(null);
  const [orders, setOrders] = useState<RealOrder[]>([]);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<"Tutti" | OrderStatus>("Tutti");

  const loadOpsData = async () => {
    try {
      const [invRes, crmRes, sdiRes] = await Promise.all([
        fetch("/api/admin/invoices", { cache: "no-store" }),
        fetch("/api/admin/crm", { cache: "no-store" }),
        fetch("/api/sdi/status?summaryOnly=1", { cache: "no-store" }),
      ]);

      if (sdiRes.ok) {
        const sdiData = await sdiRes.json().catch(() => ({}));
        if (sdiData?.config) {
          setSdiConnection({
            configured: Boolean(sdiData.config.configured),
            mode: sdiData.config.mode === "prod" ? "prod" : "test",
            codiceDestinatario: String(sdiData.config.codiceDestinatario || "5NYCUR5"),
          });
        }
      }

      if (invRes.ok) {
        const invData = await invRes.json().catch(() => ({}));
        const history = Array.isArray(invData?.history) ? invData.history : [];
        setPassiveInvoices(
          history.map((h: any) => {
            const d = h?.details || {};
            return {
              id: String(h.id),
              docNumber: String(d.invoiceNumber || "—"),
              supplier: String(d.supplierName || "Fornitore"),
              brand: String(d.brandName || "—"),
              date: formatDateTime(String(h.created_at || "")),
              updatedExistingCount: Number(d.updatedExistingCount || 0),
              insertedNewCount: Number(d.insertedNewCount || 0),
              totalUnitsAdded: Number(d.totalUnitsAdded || 0),
              operator: String(h.operator || "Renato"),
            };
          }),
        );
      }

      if (crmRes.ok) {
        const crmData = await crmRes.json().catch(() => ({}));
        const sales = Array.isArray(crmData?.sales) ? crmData.sales : [];

        setActiveInvoices(
          sales
            .filter((s: any) => s.sale_type === "fattura_sdi" || Boolean(s.sdi_identifier))
            .map((s: any) => ({
              id: String(s.id),
              number: String(s.sdi_identifier || s.sale_number || "—"),
              date: formatDateTime(String(s.created_at || "")),
              customer: String(s.customer_name || s.operator_name || "Cliente"),
              recipient: String(s.customer_sdi || "0000000"),
              total: Number(s.total_amount || 0),
              sdiStatus:
                s.sdi_status === "accepted"
                  ? "Accettata"
                  : s.sdi_status === "sent"
                    ? "Trasmessa"
                    : s.sdi_status === "rejected"
                      ? "Scartata"
                      : "In attesa invio",
            })),
        );

        setOrders(
          sales
            .filter(
              (s: any) =>
                s.payment_method === "online" ||
                String(s.sale_number || "").startsWith("WEB-"),
            )
            .map((s: any) => ({
              id: String(s.id),
              saleNumber: String(s.sale_number || s.id),
              date: formatDateTime(String(s.created_at || "")),
              customer: String(s.customer_name || "Cliente E-Commerce"),
              city: String(s.customer_city || "—"),
              amount: Number(s.total_amount || 0),
              items: Number(s.items_count || 1),
              productSummary: String(s.product_name || ""),
              status:
                s.shipping_status === "Consegnato" ||
                s.shipping_status === "Ritiro in Gioielleria"
                  ? s.shipping_status
                  : "Da Spedire",
              paymentMethod: String(s.payment_method || "online"),
            })),
        );
      }
    } catch {
      // Silenzioso se API temporaneamente non disponibile
    }
  };

  useEffect(() => {
    void loadOpsData();
  }, []);

  const orderFilters: ("Tutti" | OrderStatus)[] = [
    "Tutti",
    "Da Spedire",
    "Ritiro in Gioielleria",
    "Consegnato",
  ];

  const filteredOrders = useMemo(
    () =>
      orderFilter === "Tutti"
        ? orders
        : orders.filter((order) => order.status === orderFilter),
    [orders, orderFilter],
  );

  const updateOrderStatus = async (orderId: string, status: OrderStatus) => {
    const prevOrders = orders;
    setOrders((current) =>
      current.map((order) =>
        order.id === orderId ? { ...order, status } : order,
      ),
    );
    try {
      const res = await fetch("/api/admin/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_order_status",
          saleId: orderId,
          status,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setOrderNotice(`Stato ordine aggiornato su "${status}" sul database.`);
    } catch {
      setOrders(prevOrders);
      setOrderNotice("Impossibile aggiornare lo stato dell'ordine sul database.");
    }
  };

  /* -------------------------- Sezione: Audit ------------------------------ */

  const [auditOperator, setAuditOperator] = useState<"Tutti" | CassaOperator>("Tutti");

  const filteredTransactions = useMemo(
    () =>
      auditOperator === "Tutti"
        ? liveTransactions
        : liveTransactions.filter((tx) => tx.operator === auditOperator),
    [liveTransactions, auditOperator],
  );

  const activeMeta = SECTIONS.find((section) => section.id === activeSection) ?? SECTIONS[0];

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-ink">
      <div className="flex min-h-screen">
        {/* ================================================================
            SIDEBAR DI NAVIGAZIONE — BLU ORO&CO #012236 · ACCENTI ORO #C5A059
            ================================================================ */}
        <aside className="sticky top-0 hidden h-screen w-60 xl:w-64 shrink-0 flex-col justify-between bg-[#012236] lg:flex">
          <div>
            <div className="border-b border-white/10 bg-[#011929]/80 px-6 py-6">
              <Logo variant="wordmark" tone="light" className="h-10 w-auto" />
              <p className="mt-3 text-[0.6rem] uppercase tracking-[0.22em] text-[#E2C992]">
                Gestionale Gioielleria
              </p>
            </div>

            <p className="px-6 pt-6 text-[0.6rem] font-bold uppercase tracking-[0.2em] text-white/40">
              Sezioni Gestionale
            </p>
            <nav className="mt-3 flex flex-col gap-1 px-3">
              {SECTIONS.map((section) => {
                const isActive = section.id === activeSection;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => setActiveSection(section.id)}
                    className={cn(
                      "group flex items-center gap-3 rounded-sm border px-3 py-2.5 text-left transition-colors",
                      isActive
                        ? "border-[#C5A059]/50 bg-white/10"
                        : "border-transparent hover:border-white/10 hover:bg-white/5",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-8 w-8 shrink-0 place-items-center rounded-sm transition-colors",
                        isActive
                          ? "bg-[#C5A059] text-[#0A0A0A]"
                          : "bg-white/5 text-[#C5A059] group-hover:bg-white/10",
                      )}
                    >
                      <section.icon className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-sm font-semibold",
                          isActive ? "text-white" : "text-white/75 group-hover:text-white",
                        )}
                      >
                        {section.label}
                      </span>
                      <span className="block truncate text-[0.62rem] text-white/40">
                        {section.caption}
                      </span>
                    </span>
                    {section.id === "inventory" && allProducts.length > 0 && (
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[0.62rem] font-bold text-white/80" title="Totale articoli in magazzino">
                        {allProducts.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-white/10 bg-[#011929]/80 px-5 py-4">
            <div className="flex items-center gap-2 text-[0.62rem] uppercase tracking-[0.14em] text-white/80">
              <Database
                className={cn(
                  "h-3.5 w-3.5",
                  dbProducts.length > 0 && !inventoryError ? "text-emerald-400" : "text-amber-400",
                )}
              />
              {dbProducts.length > 0 && !inventoryError
                ? "Database Dedicato Attivo"
                : "Verifica Database..."}
            </div>
            <p className="mt-1.5 text-[0.62rem] leading-relaxed text-white/50">
              Connessione database dedicato Oroeco. Keepalive giornaliero attivo.
            </p>
          </div>
        </aside>

        {/* ================================================================
            COLONNA PRINCIPALE: TOPBAR + CONTENUTO
            ================================================================ */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* TOPBAR OPERATIVA */}
          <header className="sticky top-0 z-30 border-b border-[#011929] bg-[#012236] text-white">
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 md:px-5 xl:px-6 lg:flex-nowrap">
              <div className="flex min-w-0 shrink-0 items-center gap-3">
                <Logo variant="wordmark" tone="light" className="h-8 w-auto lg:hidden" />
                <div className="min-w-0">
                  <p className="whitespace-nowrap text-[0.58rem] uppercase tracking-[0.2em] text-[#C5A059]">
                    Gestionale ORO&amp;CO · Amministrazione
                  </p>
                  <h1 className="whitespace-nowrap font-serif text-lg leading-tight text-white">
                    {activeMeta.label}
                  </h1>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 lg:flex-nowrap">
                <span
                  title="Cassa Fiscale Axon Aura RT non ancora connessa in rete"
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border border-white/15 bg-white/5 px-2.5 py-1.5 text-[0.64rem] text-white/65"
                >
                  <LiveDot tone="offline" />
                  <span>Cassa Aura RT: Non connessa</span>
                </span>
                <span
                  title={
                    dbProducts.length > 0 && !inventoryError
                      ? "Database Dedicato Oroeco connesso"
                      : "Connessione al database in verifica"
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border border-white/15 bg-white/5 px-2.5 py-1.5 text-[0.64rem] text-white/85"
                >
                  <LiveDot tone={dbProducts.length > 0 && !inventoryError ? "green" : "amber"} />
                  <span>
                    {dbProducts.length > 0 && !inventoryError
                      ? "Database: Connesso"
                      : "Database: Verifica..."}
                  </span>
                </span>
                <Link
                  href="/admin/cassa"
                  title="Apri Cassa Banco & Pistola Barcode"
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm bg-[#C5A059] px-3 py-1.5 text-[0.64rem] font-bold uppercase tracking-[0.1em] text-[#0A0A0A] transition-colors hover:bg-[#d4af37]"
                >
                  <ScanBarcode className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                  <span>
                    Apri Cassa Banco
                    <span className="hidden 2xl:inline"> &amp; Pistola Barcode</span>
                  </span>
                </Link>
                <Link
                  href="/"
                  title="Vedi Sito Pubblico"
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border border-white/20 px-2.5 py-1.5 text-[0.64rem] font-semibold uppercase tracking-[0.1em] text-white/80 transition-colors hover:border-[#C5A059] hover:text-[#C5A059]"
                >
                  <Store className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span>
                    Vedi Sito
                    <span className="hidden 2xl:inline"> Pubblico</span>
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/admin/auth/logout", { method: "POST" }).catch(() => null);
                    window.location.href = "/admin/login";
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border border-red-400/40 bg-red-500/10 px-2.5 py-1.5 text-[0.64rem] font-semibold uppercase tracking-[0.1em] text-red-200 transition-colors hover:border-red-300 hover:bg-red-500/20 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span>Esci</span>
                </button>
              </div>
            </div>

            {/* Navigazione mobile a scorrimento orizzontale */}
            <nav className="flex gap-2 overflow-x-auto border-t border-white/10 px-4 py-2.5 lg:hidden">
              {SECTIONS.map((section) => {
                const isActive = section.id === activeSection;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => setActiveSection(section.id)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors",
                      isActive
                        ? "border-[#C5A059] bg-[#C5A059] text-[#0A0A0A]"
                        : "border-white/15 text-white/70",
                    )}
                  >
                    <section.icon className="h-3.5 w-3.5" strokeWidth={2} />
                    {section.label}
                  </button>
                );
              })}
            </nav>
          </header>

          <main className="flex-1 px-4 py-5 md:px-5 xl:px-6">
            {/* ============================================================
                SEZIONE 1 — PANORAMICA & KPI
                ============================================================ */}
            {activeSection === "overview" && (
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label="Valore Magazzino Totale (Online + Offline)"
                    value={formatPrice(kpi.totalValue)}
                    hint={`Listino vendita × giacenza reale · Online ${formatPrice(kpi.onlineValue)} + Offline ${formatPrice(kpi.offlineValue)}`}
                    icon={Coins}
                    trend={`${onlineCount} online · ${cassaOnlyCount} offline (Solo Cassa)`}
                  />
                  <KpiCard
                    label="Pezzi Totali in Stock"
                    value={`${kpi.totalPieces} pz`}
                    hint={`Distribuiti su ${allProducts.length} articoli censiti`}
                    icon={Boxes}
                  />
                  <KpiCard
                    label="Esauriti / Sotto-scorta"
                    value={`${kpi.outOfStock} / ${kpi.lowStock}`}
                    hint="Articoli a giacenza zero oppure con ultimo pezzo"
                    icon={AlertTriangle}
                    trend={kpi.outOfStock > 0 ? "Riassortimento consigliato" : "Scorte regolari"}
                  />
                  <KpiCard
                    label="Movimenti Registrati Oggi"
                    value={`${todayMovements}`}
                    hint={`Registro scatola nera: ${liveTransactions.length} transazioni totali`}
                    icon={History}
                  />
                </div>

                <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
                  {/* Ultimi movimenti */}
                  <Card>
                    <CardHeader
                      icon={Receipt}
                      title="Ultimi Movimenti Cassa &amp; Magazzino"
                      caption="Scorcio cronologico dal registro transazioni"
                      action={
                        <button
                          type="button"
                          onClick={() => setActiveSection("audit")}
                          className="inline-flex items-center gap-1.5 rounded-sm border border-[#E5E0D5] px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-wider text-graphite transition-colors hover:border-[#C5A059] hover:text-ink"
                        >
                          <ScrollText className="h-3.5 w-3.5" />
                          Apri Scatola Nera
                        </button>
                      }
                    />
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[640px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-[#E5E0D5] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                            <th className="px-5 py-3 font-semibold">Data &amp; Ora</th>
                            <th className="px-5 py-3 font-semibold">Articolo</th>
                            <th className="px-5 py-3 font-semibold">Tipo</th>
                            <th className="px-5 py-3 text-center font-semibold">Q.tà</th>
                            <th className="px-5 py-3 font-semibold">Operatore</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEAE0]">
                          {recentTransactions.length === 0 ? (
                            <EmptyRow
                              colSpan={5}
                              message="Nessun movimento registrato. Le vendite dalla cassa e i carichi da magazzino compariranno qui in tempo reale."
                            />
                          ) : (
                            recentTransactions.map((tx) => (
                              <tr key={tx.id} className="transition-colors hover:bg-[#F8F7F4]/70">
                                <td className="whitespace-nowrap px-5 py-3 font-mono text-[0.72rem] text-graphite-soft">
                                  {formatDateTime(tx.timestamp)}
                                </td>
                                <td className="px-5 py-3">
                                  <span className="block font-medium text-ink">
                                    {tx.productName}
                                  </span>
                                  <span className="block font-mono text-[0.62rem] text-graphite-soft">
                                    {tx.barcode}
                                  </span>
                                </td>
                                <td className="px-5 py-3">
                                  <MovementBadge type={tx.movementType} />
                                </td>
                                <td
                                  className={cn(
                                    "px-5 py-3 text-center font-mono font-bold",
                                    tx.changeQuantity >= 0
                                      ? "text-emerald-700"
                                      : "text-red-600",
                                  )}
                                >
                                  {tx.changeQuantity >= 0 ? "+" : ""}
                                  {tx.changeQuantity}
                                </td>
                                <td className="px-5 py-3 text-graphite">{tx.operator}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </Card>

                  {/* Riepilogo connessioni */}
                  <Card>
                    <CardHeader
                      icon={Wifi}
                      title="Stato Connessioni"
                      caption="Integrazioni hardware e fiscali"
                    />
                    <ul className="divide-y divide-[#EFEAE0]">
                      <li className="flex items-start gap-3 px-5 py-4">
                        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-sm bg-[#F8F7F4] text-slate-500">
                          <Calculator className="h-4 w-4" strokeWidth={2} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-ink">
                              Cassa Axon Aura RT
                            </p>
                            <LiveDot tone="offline" />
                          </div>
                          <p className="text-xs text-graphite-soft">
                            Non connessa · Configurabile in Connessioni quando attiva in sede
                          </p>
                        </div>
                      </li>
                      <li className="flex items-start gap-3 px-5 py-4">
                        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-sm bg-[#F8F7F4] text-slate-500">
                          <ShieldCheck className="h-4 w-4" strokeWidth={2} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-ink">
                              SDI · Agenzia delle Entrate
                            </p>
                            <LiveDot
                              tone={
                                sdiConnection?.configured
                                  ? sdiConnection.mode === "prod"
                                    ? "green"
                                    : "amber"
                                  : "offline"
                              }
                            />
                          </div>
                          <p className="text-xs text-graphite-soft">
                            {sdiConnection?.configured
                              ? sdiConnection.mode === "prod"
                                ? `Connesso Live · Codice SDI ${sdiConnection.codiceDestinatario}`
                                : `Sandbox attiva · Codice SDI ${sdiConnection.codiceDestinatario} (attesa ricarica R1000)`
                              : "Da collegare · Parametri intermediario nella sezione Connessioni"}
                          </p>
                        </div>
                      </li>
                      <li className="flex items-start gap-3 px-5 py-4">
                        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-sm bg-[#F8F7F4] text-[#C5A059]">
                          <Database className="h-4 w-4" strokeWidth={2} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-ink">
                              Database Cloud Dedicato
                            </p>
                            <LiveDot tone={dbProducts.length > 0 && !inventoryError ? "green" : "amber"} />
                          </div>
                          <p className="text-xs text-graphite">
                            {dbProducts.length > 0 && !inventoryError
                              ? "Connesso (Archivio Oroeco)"
                              : "Connessione al database in verifica"}
                          </p>
                        </div>
                      </li>
                      <li className="flex items-start gap-3 px-5 py-4">
                        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-sm bg-[#F8F7F4] text-[#C5A059]">
                          <ScanBarcode className="h-4 w-4" strokeWidth={2} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-ink">
                              Pistola Barcode USB / BT
                            </p>
                            <LiveDot tone="amber" />
                          </div>
                          <p className="text-xs text-graphite-soft">
                            Modalità tastiera HID pronta su Cassa Banco (EAN-13 ed SKU)
                          </p>
                        </div>
                      </li>
                    </ul>
                    <div className="border-t border-[#E5E0D5] px-5 py-4">
                      <Link
                        href="/admin/cassa"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-sm bg-[#012236] px-4 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[#C5A059] transition-colors hover:bg-[#011929]"
                      >
                        <Banknote className="h-4 w-4" />
                        Apri Terminale Cassa Banco
                      </Link>
                    </div>
                  </Card>
                </div>
              </div>
            )}

            {/* ============================================================
                SEZIONE 2 — MAGAZZINO & CATALOGO & APPROVAZIONI
                ============================================================ */}
            {activeSection === "inventory" && (
              <div className="space-y-6">
                <Card className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-sm bg-[#012236] text-[#C5A059]">
                        <Package className="h-5 w-5" strokeWidth={1.9} />
                      </span>
                      <div>
                        <h2 className="font-serif text-xl font-semibold text-ink">
                          Magazzino &amp; Approvazione Catalogo Gioielli
                        </h2>
                        <p className="text-xs text-graphite-soft">
                          {filteredProducts.length} articoli visualizzati · Database Dedicato Oroeco
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={loadDbProducts}
                        disabled={loadingDb}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-3 py-2 text-[0.65rem] font-bold uppercase tracking-wider text-graphite transition-colors hover:border-[#C5A059] hover:text-ink disabled:opacity-50"
                      >
                        <RefreshCw className={cn("h-3.5 w-3.5", loadingDb && "animate-spin")} />
                        Ricarica DB
                      </button>
                    </div>
                  </div>

                  {/* Tab Canale & Visibilità Web / Cassa */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-y border-[#E5E0D5] py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[0.68rem] font-bold uppercase tracking-wider text-graphite mr-1">
                        Canale Vendita:
                      </span>
                      <button
                        type="button"
                        onClick={() => setApprovalTab("all")}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-bold transition-colors",
                          approvalTab === "all"
                            ? "bg-[#012236] text-white shadow-xs"
                            : "bg-[#F8F7F4] text-graphite hover:text-ink"
                        )}
                      >
                        <Building2 className="h-3.5 w-3.5" />
                        Tutti i Prodotti Negozio ({allProducts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setApprovalTab("online")}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-bold transition-colors",
                          approvalTab === "online"
                            ? "bg-emerald-700 text-white shadow-xs"
                            : "bg-[#F8F7F4] text-graphite hover:text-ink"
                        )}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Online su E-Commerce ({onlineCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setApprovalTab("cassa_only")}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-bold transition-colors",
                          approvalTab === "cassa_only"
                            ? "bg-amber-700 text-white shadow-xs"
                            : "bg-[#F8F7F4] text-graphite hover:text-ink"
                        )}
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Solo Cassa Banco / Offline ({cassaOnlyCount})
                      </button>
                    </div>

                    {/* Azione di Pubblicazione Massiva */}
                    {cassaOnlyCount > 0 && approvalTab === "cassa_only" && (
                      <button
                        type="button"
                        onClick={handleBulkApproveFiltered}
                        disabled={bulkApproving}
                        className="inline-flex items-center gap-2 rounded-sm bg-emerald-700 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCheck className="h-4 w-4" />
                        {bulkApproving ? "Pubblicazione in corso…" : `Pubblica Tutti i ${filteredProducts.length} sul Sito`}
                      </button>
                    )}
                  </div>

                  {inventoryError ? (
                    <div className="mt-4 flex items-start justify-between gap-3 rounded-sm border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                      <span className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={2.2} />
                        {inventoryError}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInventoryError(null)}
                        aria-label="Chiudi errore"
                        className="text-red-700/70 hover:text-red-900"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : null}

                  {inventoryNotice ? (
                    <div className="mt-4 flex items-start justify-between gap-3 rounded-sm border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                      <span className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} />
                        {inventoryNotice}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInventoryNotice(null)}
                        aria-label="Chiudi avviso"
                        className="text-emerald-700/70 hover:text-emerald-900"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : null}

                  {/* Barra di ricerca + categorie + brand su una sola riga */}
                  <div className="mt-5 flex flex-wrap items-center gap-2 lg:flex-nowrap">
                    <div className="flex min-w-[140px] flex-1 items-center gap-2 rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-3 focus-within:border-[#C5A059]">
                      <Search className="h-3.5 w-3.5 shrink-0 text-graphite-soft" />
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Cerca nome, SKU, codice o prezzo…"
                        className="h-9 w-full min-w-0 bg-transparent text-xs text-ink outline-none placeholder:text-graphite-soft"
                      />
                      {query ? (
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          aria-label="Pulisci ricerca"
                          className="shrink-0 text-graphite-soft hover:text-ink"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap shrink-0 items-center gap-1 lg:flex-nowrap">
                      {CATEGORY_FILTERS.map((category) => (
                        <button
                          key={category.id}
                          type="button"
                          onClick={() => setCategoryFilter(category.id)}
                          className={cn(
                            "shrink-0 whitespace-nowrap rounded-sm border px-2 py-2 text-[0.6rem] font-bold uppercase tracking-[0.06em] transition-colors",
                            categoryFilter === category.id
                              ? "border-[#C5A059] bg-[#C5A059] text-[#0A0A0A]"
                              : "border-[#E5E0D5] bg-white text-graphite hover:border-[#C5A059]",
                          )}
                        >
                          {category.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative shrink-0">
                      <select
                        value={brandFilter}
                        onChange={(event) => setBrandFilter(event.target.value)}
                        className="h-9 w-full appearance-none rounded-sm border border-[#E5E0D5] bg-white pl-3 pr-8 text-xs text-ink outline-none focus:border-[#C5A059] lg:w-44 xl:w-52"
                      >
                        <option value="all">Tutti i brand ({allProducts.length})</option>
                        {availableBrands.map((brand) => (
                          <option key={brand.id} value={brand.slug}>
                            {brand.name} ({brand.count})
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                    </div>
                  </div>

                  {/* Filtri e ordinamento prezzo */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#EFEAE0] pt-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[0.65rem] font-bold uppercase tracking-wider text-graphite-soft">
                        Prezzo:
                      </span>
                      <div className="relative">
                        <select
                          value={priceSort}
                          onChange={(e) =>
                            setPriceSort(e.target.value as "default" | "price_asc" | "price_desc")
                          }
                          aria-label="Ordina per prezzo"
                          className="h-9 appearance-none rounded-sm border border-[#E5E0D5] bg-white pl-3 pr-8 text-xs font-semibold text-ink outline-none focus:border-[#C5A059]"
                        >
                          <option value="default">Ordine predefinito</option>
                          <option value="price_asc">Prezzo: crescente (dal più basso ↑)</option>
                          <option value="price_desc">Prezzo: decrescente (dal più alto ↓)</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={minPriceFilter}
                        onChange={(e) => setMinPriceFilter(e.target.value)}
                        placeholder="Prezzo min €"
                        aria-label="Prezzo minimo"
                        className="h-9 w-28 rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 text-xs text-ink outline-none focus:border-[#C5A059] placeholder:text-graphite-soft"
                      />
                      <span className="text-xs text-graphite-soft">–</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={maxPriceFilter}
                        onChange={(e) => setMaxPriceFilter(e.target.value)}
                        placeholder="Prezzo max €"
                        aria-label="Prezzo massimo"
                        className="h-9 w-28 rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 text-xs text-ink outline-none focus:border-[#C5A059] placeholder:text-graphite-soft"
                      />
                    </div>

                    {(priceSort !== "default" || minPriceFilter || maxPriceFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPriceSort("default");
                          setMinPriceFilter("");
                          setMaxPriceFilter("");
                        }}
                        className="inline-flex h-9 items-center gap-1 rounded-sm border border-[#E5E0D5] bg-white px-2.5 text-[0.68rem] font-semibold text-graphite transition-colors hover:border-[#C5A059] hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" />
                        Azzera filtri prezzo
                      </button>
                    )}
                  </div>
                </Card>

                <Card>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] lg:min-w-0 lg:table-fixed text-left text-xs xl:text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E0D5] text-[0.6rem] uppercase tracking-[0.12em] text-graphite-soft bg-[#FAF9F5]">
                          <th className="w-9 px-2 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={allPageSelected}
                              onChange={handleToggleSelectPage}
                              aria-label="Seleziona i prodotti della pagina corrente"
                              className="h-4 w-4 rounded border-gray-300 text-gold focus:ring-gold cursor-pointer accent-[#C5A059]"
                              title={allPageSelected ? "Deseleziona pagina corrente" : "Seleziona pagina corrente"}
                            />
                          </th>
                          <th className="px-2.5 py-3 font-semibold">Articolo</th>
                          <th className="w-[144px] xl:w-[168px] px-2 py-3 font-semibold">Codici &amp; Fornitore</th>
                          <th className="w-[84px] xl:w-[98px] px-2 py-3 font-semibold">Costo &amp; Ric.</th>
                          <th className="w-[90px] xl:w-[106px] px-2 py-3 text-right font-semibold">
                            <button
                              type="button"
                              onClick={cyclePriceSort}
                              title="Prezzo Pubblico — clicca per ordinare (crescente / decrescente)"
                              className={cn(
                                "ml-auto inline-flex items-center gap-1 uppercase tracking-[0.12em] transition-colors cursor-pointer",
                                priceSort !== "default"
                                  ? "text-[#C5A059] font-bold"
                                  : "text-graphite-soft hover:text-ink",
                              )}
                            >
                              <span>Prezzo</span>
                              {priceSort === "price_asc" ? (
                                <ArrowUp className="h-3.5 w-3.5" />
                              ) : priceSort === "price_desc" ? (
                                <ArrowDown className="h-3.5 w-3.5" />
                              ) : (
                                <ArrowUpDown className="h-3.5 w-3.5 opacity-70" />
                              )}
                            </button>
                          </th>
                          <th className="w-[100px] xl:w-[114px] px-2 py-3 text-center font-semibold">Giacenza</th>
                          <th className="w-[152px] xl:w-[168px] px-2 py-3 text-center font-semibold">Canale &amp; Azioni</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0]">
                        {paginatedEntries.length === 0 ? (
                          <EmptyRow
                            colSpan={7}
                            message="Nessun articolo corrisponde ai filtri selezionati."
                          />
                        ) : (
                          paginatedEntries.map((entry) => (
                            <InventoryProductRow
                              key={entry.product.id}
                              product={entry.product}
                              quantity={stockFor(entry.product)}
                              variantsCount={entry.variantsCount}
                              isSelected={selectedIdSet.has(entry.product.id)}
                              isProcessing={approvingIdSet.has(entry.product.id)}
                              isStockUpdating={stockUpdatingIdSet.has(entry.product.id)}
                              onInspect={setInspectingProduct}
                              onToggleSelect={handleToggleSelect}
                              onAdjustStock={handleAdjustStock}
                              onToggleVisibility={handleToggleVisibility}
                              onPrintLabel={handlePrintSingleLabel}
                            />
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Paginazione tabella Magazzino (rende istantanea la ricerca su migliaia di articoli) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E0D5] bg-[#FAF9F5] px-4 py-3 text-xs text-graphite">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        {filteredEntries.length === 0
                          ? "0 articoli"
                          : `Mostrando ${pageStartIndex + 1}–${pageEndIndex} di ${filteredEntries.length} articoli`}
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[0.68rem] text-graphite-soft">
                        <span>Righe:</span>
                        <select
                          value={inventoryPageSize}
                          onChange={(e) => setInventoryPageSize(Number(e.target.value))}
                          className="h-7 rounded-sm border border-[#E5E0D5] bg-white px-2 text-xs text-ink outline-none focus:border-[#C5A059]"
                        >
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                          <option value={200}>200</option>
                        </select>
                      </label>
                    </div>
                    {totalInventoryPages > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeInventoryPage <= 1}
                          onClick={() => setInventoryPage(1)}
                          className="rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.68rem] font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Prima
                        </button>
                        <button
                          type="button"
                          disabled={safeInventoryPage <= 1}
                          onClick={() => setInventoryPage(Math.max(1, safeInventoryPage - 1))}
                          className="rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.68rem] font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Precedente
                        </button>
                        <span className="px-2 font-mono text-[0.7rem] text-ink">
                          Pagina {safeInventoryPage} / {totalInventoryPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeInventoryPage >= totalInventoryPages}
                          onClick={() => setInventoryPage(Math.min(totalInventoryPages, safeInventoryPage + 1))}
                          className="rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.68rem] font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Successiva
                        </button>
                        <button
                          type="button"
                          disabled={safeInventoryPage >= totalInventoryPages}
                          onClick={() => setInventoryPage(totalInventoryPages)}
                          className="rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1 text-[0.68rem] font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Ultima
                        </button>
                      </div>
                    )}
                  </div>
                </Card>
              </div>
            )}

            {/* ============================================================
                SEZIONE 3 — FATTURE SDI & FORNITORI
                ============================================================ */}
            {activeSection === "invoices" && (
              <div className="space-y-6">
                {/* Centrale SDI + Autofatture Estere (TD17/18/19) + Storico Danea 2019-2026 */}
                <AdminSdiBillingHub
                  onStageInboundXml={(xml, label) => {
                    setStagedFromSdi({ xml, label, requestId: Date.now() });
                  }}
                />

                {/* Compartimento Stagno XML FatturaPA Reale */}
                <SupplierInvoiceStagingSection
                  externalXml={stagedFromSdi}
                  onCommitted={() => {
                    loadDbProducts();
                    void loadOpsData();
                  }}
                />

                {/* Fatture passive fornitori reali registrate */}
                <Card>
                  <CardHeader
                    icon={Download}
                    title="Fatture Fornitori Caricate (Storico Reale)"
                    caption="Documenti XML acquisiti in magazzino"
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E0D5] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                          <th className="px-5 py-3 font-semibold">N. Documento</th>
                          <th className="px-5 py-3 font-semibold">Fornitore</th>
                          <th className="px-5 py-3 font-semibold">Brand</th>
                          <th className="px-5 py-3 font-semibold">Data Carico</th>
                          <th className="px-5 py-3 text-center font-semibold">Articoli / Pezzi</th>
                          <th className="px-5 py-3 font-semibold">Operatore</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0]">
                        {passiveInvoices.length === 0 ? (
                          <EmptyRow
                            colSpan={6}
                            message="Nessuna fattura fornitore ancora caricata. Carica un file XML FatturaPA qui sopra per aggiornare il magazzino."
                          />
                        ) : (
                          passiveInvoices.map((invoice) => (
                            <tr
                              key={invoice.id}
                              className="transition-colors hover:bg-[#F8F7F4]/70"
                            >
                              <td className="px-5 py-3 font-mono text-[0.72rem] text-ink">
                                {invoice.docNumber}
                              </td>
                              <td className="px-5 py-3">
                                <span className="flex items-center gap-2 font-medium text-ink">
                                  <Building2 className="h-3.5 w-3.5 text-[#C5A059]" />
                                  {invoice.supplier}
                                </span>
                              </td>
                              <td className="px-5 py-3 text-graphite">{invoice.brand}</td>
                              <td className="px-5 py-3 text-graphite">{invoice.date}</td>
                              <td className="px-5 py-3 text-center font-mono text-xs text-ink">
                                +{invoice.totalUnitsAdded} pz ({invoice.updatedExistingCount} agg. · {invoice.insertedNewCount} nuovi)
                              </td>
                              <td className="px-5 py-3 text-graphite">{invoice.operator}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>

                {/* Fatture attive emesse reali */}
                <Card>
                  <CardHeader
                    icon={FileText}
                    title="Fatture Attive Emesse (Reali dal Banco & Sito)"
                    caption="Documenti fiscali registrati sul database"
                    action={
                      <Link
                        href="/admin/cassa"
                        className="inline-flex items-center gap-1.5 rounded-sm bg-[#012236] px-3.5 py-2 text-[0.65rem] font-bold uppercase tracking-wider text-[#C5A059] transition-colors hover:bg-[#011929]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Emetti Nuova Fattura
                      </Link>
                    }
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E0D5] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                          <th className="px-5 py-3 font-semibold">N. Documento</th>
                          <th className="px-5 py-3 font-semibold">Cliente</th>
                          <th className="px-5 py-3 font-semibold">Data</th>
                          <th className="px-5 py-3 text-center font-semibold">
                            Cod. Destinatario
                          </th>
                          <th className="px-5 py-3 text-right font-semibold">Totale</th>
                          <th className="px-5 py-3 text-center font-semibold">Stato SDI</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0]">
                        {activeInvoices.length === 0 ? (
                          <EmptyRow
                            colSpan={6}
                            message="Nessuna fattura attiva emessa finora."
                          />
                        ) : (
                          activeInvoices.map((invoice) => (
                            <tr
                              key={invoice.id}
                              className="transition-colors hover:bg-[#F8F7F4]/70"
                            >
                              <td className="px-5 py-3 font-mono text-[0.72rem] text-ink">
                                {invoice.number}
                              </td>
                              <td className="px-5 py-3 font-medium text-ink">
                                {invoice.customer}
                              </td>
                              <td className="px-5 py-3 text-graphite">{invoice.date}</td>
                              <td className="px-5 py-3 text-center font-mono text-[0.72rem] text-graphite">
                                {invoice.recipient}
                              </td>
                              <td className="px-5 py-3 text-right font-semibold text-ink">
                                {formatPrice(invoice.total)}
                              </td>
                              <td className="px-5 py-3 text-center">
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wider",
                                    invoice.sdiStatus === "Accettata" || invoice.sdiStatus === "Trasmessa"
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-amber-200 bg-amber-50 text-amber-700",
                                  )}
                                >
                                  <BadgeCheck className="h-3.5 w-3.5" />
                                  {invoice.sdiStatus}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}

            {/* ============================================================
                SEZIONE 4 — ORDINI E-COMMERCE & SPEDIZIONI
                ============================================================ */}
            {activeSection === "orders" && (
              <div className="space-y-6">
                <Card className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-sm bg-[#012236] text-[#C5A059]">
                        <Truck className="h-5 w-5" strokeWidth={1.9} />
                      </span>
                      <div>
                        <h2 className="font-serif text-xl font-semibold text-ink">
                          Ordini E-Commerce &amp; Ritiri
                        </h2>
                        <p className="text-xs text-graphite-soft">
                          {filteredOrders.length} {filteredOrders.length === 1 ? "ordine reale" : "ordini reali"} dal database
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {orderFilters.map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setOrderFilter(status)}
                          className={cn(
                            "rounded-sm border px-3 py-2 text-[0.65rem] font-bold uppercase tracking-wider transition-colors",
                            orderFilter === status
                              ? "border-[#C5A059] bg-[#C5A059] text-[#0A0A0A]"
                              : "border-[#E5E0D5] bg-white text-graphite hover:border-[#C5A059]",
                          )}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                  </div>
                  {orderNotice ? (
                    <div className="mt-4 flex items-center justify-between rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-3.5 py-2 text-xs text-graphite">
                      <span>{orderNotice}</span>
                      <button
                        type="button"
                        onClick={() => setOrderNotice(null)}
                        aria-label="Chiudi avviso ordine"
                        className="text-graphite-soft hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </Card>

                <Card>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E0D5] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                          <th className="px-5 py-3 font-semibold">Ordine</th>
                          <th className="px-5 py-3 font-semibold">Cliente</th>
                          <th className="px-5 py-3 font-semibold">Articoli</th>
                          <th className="px-5 py-3 text-right font-semibold">Importo</th>
                          <th className="px-5 py-3 text-center font-semibold">Stato</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0]">
                        {filteredOrders.length === 0 ? (
                          <EmptyRow
                            colSpan={5}
                            message="Nessun ordine e-commerce ancora registrato."
                          />
                        ) : (
                          filteredOrders.map((order) => (
                            <tr
                              key={order.id}
                              className="align-middle transition-colors hover:bg-[#F8F7F4]/70"
                            >
                              <td className="px-5 py-3">
                                <span className="block font-mono text-[0.72rem] font-semibold text-ink">
                                  {order.saleNumber}
                                </span>
                                <span className="block text-[0.65rem] text-graphite-soft">
                                  {order.date}
                                </span>
                              </td>
                              <td className="px-5 py-3">
                                <span className="flex items-center gap-2 font-medium text-ink">
                                  <Store className="h-3.5 w-3.5 text-[#C5A059]" />
                                  {order.customer}
                                </span>
                                <span className="block text-[0.65rem] text-graphite-soft">
                                  {order.city} · {order.items}{" "}
                                  {order.items === 1 ? "articolo" : "articoli"}
                                </span>
                              </td>
                              <td className="px-5 py-3">
                                <span className="block text-xs text-graphite">
                                  {order.productSummary || "Acquisto online"}
                                </span>
                              </td>
                              <td className="px-5 py-3 text-right font-semibold text-ink">
                                {formatPrice(order.amount)}
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex flex-col items-center gap-2">
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wider",
                                      order.status === "Consegnato" &&
                                        "border-emerald-200 bg-emerald-50 text-emerald-700",
                                      order.status === "Da Spedire" &&
                                        "border-amber-200 bg-amber-50 text-amber-700",
                                      order.status === "Ritiro in Gioielleria" &&
                                        "border-sky-200 bg-sky-50 text-sky-700",
                                    )}
                                  >
                                    {order.status}
                                  </span>
                                  <div className="relative">
                                    <select
                                      value={order.status}
                                      onChange={(event) =>
                                        void updateOrderStatus(
                                          order.id,
                                          event.target.value as OrderStatus,
                                        )
                                      }
                                      aria-label={`Aggiorna stato ordine ${order.saleNumber}`}
                                      className="h-8 appearance-none rounded-sm border border-[#E5E0D5] bg-white px-2.5 pr-7 text-[0.68rem] text-ink outline-none focus:border-[#C5A059]"
                                    >
                                      <option value="Da Spedire">Da Spedire</option>
                                      <option value="Ritiro in Gioielleria">
                                        Ritiro in Gioielleria
                                      </option>
                                      <option value="Consegnato">Consegnato</option>
                                    </select>
                                    <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft" />
                                  </div>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}

            {/* ============================================================
                SEZIONE 1B — STATISTICHE & TRAFFICO
                ============================================================ */}
            {activeSection === "analytics" && <AdminAnalyticsSection />}

            {/* ============================================================
                SEZIONE 6 — CRM CLIENTI
                ============================================================ */}
            {activeSection === "crm" && <AdminCrmSection />}

            {/* ============================================================
                SEZIONE — LIBRERIA MEDIA CLOUDFLARE R2
                ============================================================ */}
            {activeSection === "media" && <MediaLibrary mode="manage" />}

            {/* ============================================================
                SEZIONE 7 — CONNESSIONE FATTURAZIONE & CASSA
                ============================================================ */}
            {activeSection === "billing_connection" && (
              <AdminBillingConnectionSection />
            )}

            {/* ============================================================
                SEZIONE 5 — SCATOLA NERA & LOG OPERATORI
                ============================================================ */}
            {activeSection === "audit" && (
              <div className="space-y-6">
                <Card className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-sm bg-[#012236] text-[#C5A059]">
                        <ScrollText className="h-5 w-5" strokeWidth={1.9} />
                      </span>
                      <div>
                        <h2 className="font-serif text-xl font-semibold text-ink">
                          Scatola Nera &amp; Log Operatori
                        </h2>
                        <p className="text-xs text-graphite-soft">
                          {filteredTransactions.length} movimenti registrati nel registro
                          transazioni
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {OPERATOR_FILTERS.map((operator) => (
                        <button
                          key={operator}
                          type="button"
                          onClick={() => setAuditOperator(operator)}
                          className={cn(
                            "rounded-sm border px-3 py-2 text-[0.65rem] font-bold uppercase tracking-wider transition-colors",
                            auditOperator === operator
                              ? "border-[#C5A059] bg-[#C5A059] text-[#0A0A0A]"
                              : "border-[#E5E0D5] bg-white text-graphite hover:border-[#C5A059]",
                          )}
                        >
                          {operator}
                        </button>
                      ))}
                    </div>
                  </div>
                </Card>

                <Card>
                  <CardHeader
                    icon={History}
                    title="Registro Completo Movimentazioni"
                    caption="Tracciabilità integrale magazzino e cassa"
                    action={
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-[#F8F7F4] px-3 py-1 text-[0.62rem] font-bold uppercase tracking-wider text-graphite">
                        <Clock className="h-3.5 w-3.5 text-[#C5A059]" />
                        Ultimi 500 eventi
                      </span>
                    }
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E0D5] text-[0.62rem] uppercase tracking-[0.14em] text-graphite-soft">
                          <th className="px-5 py-3 font-semibold">Timestamp</th>
                          <th className="px-5 py-3 font-semibold">Tipo Movimento</th>
                          <th className="px-5 py-3 font-semibold">Articolo / Barcode</th>
                          <th className="px-5 py-3 text-center font-semibold">Delta</th>
                          <th className="px-5 py-3 text-center font-semibold">Giacenza</th>
                          <th className="px-5 py-3 font-semibold">Riferimento</th>
                          <th className="px-5 py-3 font-semibold">Operatore</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0]">
                        {filteredTransactions.length === 0 ? (
                          <EmptyRow
                            colSpan={7}
                            message="Registro vuoto per il filtro corrente. Ogni vendita dalla cassa, carico o rettifica verrà tracciato automaticamente qui."
                          />
                        ) : (
                          filteredTransactions.map((tx) => (
                            <tr
                              key={tx.id}
                              className="transition-colors hover:bg-[#F8F7F4]/70"
                            >
                              <td className="whitespace-nowrap px-5 py-3 font-mono text-[0.72rem] text-graphite-soft">
                                {formatDateTime(tx.timestamp)}
                              </td>
                              <td className="px-5 py-3">
                                <MovementBadge type={tx.movementType} />
                                <span className="mt-1 block text-[0.62rem] text-graphite-soft">
                                  {MOVEMENT_META[tx.movementType].description}
                                </span>
                              </td>
                              <td className="px-5 py-3">
                                <span className="block font-medium text-ink">
                                  {tx.productName}
                                </span>
                                <span className="block font-mono text-[0.62rem] text-graphite-soft">
                                  {tx.sku} · {tx.barcode}
                                </span>
                              </td>
                              <td
                                className={cn(
                                  "px-5 py-3 text-center font-mono font-bold",
                                  tx.changeQuantity >= 0
                                    ? "text-emerald-700"
                                    : "text-red-600",
                                )}
                              >
                                {tx.changeQuantity >= 0 ? "+" : ""}
                                {tx.changeQuantity}
                              </td>
                              <td className="px-5 py-3 text-center font-mono text-[0.72rem] text-graphite">
                                {tx.previousQuantity} → {tx.newQuantity}
                              </td>
                              <td className="px-5 py-3">
                                <span className="block font-mono text-[0.68rem] text-graphite">
                                  {tx.referenceId}
                                </span>
                                {tx.notes ? (
                                  <span className="block text-[0.62rem] text-graphite-soft">
                                    {tx.notes}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-5 py-3">
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1 text-[0.62rem] font-semibold text-graphite">
                                  <Coins className="h-3 w-3 text-[#C5A059]" />
                                  {tx.operator}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Barra Flottante Modifica Massiva (es. 30 prodotti in Solo Cassa) */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-6 inset-x-0 z-40 flex justify-center pointer-events-none px-4">
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-full border border-[#011929] bg-[#012236] px-5 py-3 text-white shadow-[0_12px_45px_rgba(0,0,0,0.5)]">
            <div className="flex items-center gap-2 pr-3 border-r border-white/20">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C5A059] text-xs font-bold text-[#0A0A0A]">
                {selectedIds.length}
              </span>
              <span className="text-xs font-medium text-white/90">
                {selectedIds.length === 1 ? "selezionato" : "selezionati"}
              </span>
              {filteredProducts.length > paginatedEntries.length &&
                filteredProducts.some((p) => !selectedIdSet.has(p.id)) && (
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  className="ml-1 text-[0.68rem] font-semibold text-[#E2C992] underline underline-offset-2 hover:text-white cursor-pointer"
                >
                  Seleziona tutti ({filteredProducts.length})
                </button>
              )}
            </div>

            {/* Metti in Solo Cassa */}
            <button
              type="button"
              onClick={() => handleBatchSetStatus("rejected")}
              disabled={batchProcessing}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-bold text-white transition-all hover:bg-amber-600 hover:border-amber-500 disabled:opacity-50 cursor-pointer shadow-xs"
              title="Toglie tutti i prodotti selezionati dall'e-commerce e li riserva alla cassa fisica"
            >
              <EyeOff className="h-3.5 w-3.5 text-amber-400" />
              <span>Metti in Solo Cassa</span>
            </button>

            {/* Pubblica Online */}
            <button
              type="button"
              onClick={() => handleBatchSetStatus("approved")}
              disabled={batchProcessing}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition-all hover:bg-emerald-500 disabled:opacity-50 cursor-pointer shadow-xs"
              title="Pubblica tutti i prodotti selezionati sull'e-commerce"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Pubblica Online</span>
            </button>

            {/* Stampa Etichette Gioielli */}
            <button
              type="button"
              onClick={() => {
                const selectedSet = new Set(selectedIds);
                const resolved = allProducts.filter((p) => selectedSet.has(p.id));
                if (resolved.length > 0) setLabelPrinterProducts(resolved);
              }}
              disabled={batchProcessing}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#C5A059] px-3.5 py-1.5 text-xs font-bold text-[#0A0A0A] transition-all hover:bg-[#d4af37] disabled:opacity-50 cursor-pointer shadow-xs"
              title="Stampa etichette barcode per i prodotti selezionati"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Stampa Etichette</span>
            </button>

            {/* Annulla Selezione */}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              disabled={batchProcessing}
              className="ml-1 inline-flex items-center gap-1 text-xs text-white/60 hover:text-white transition-colors cursor-pointer"
              title="Deseleziona tutti"
            >
              <X className="h-3.5 w-3.5" />
              <span>Deseleziona</span>
            </button>
          </div>
        </div>
      )}

      {/* Modale Ispezione & Approvazione Prodotto Renato */}
      <ProductInspectorModal
        product={inspectingProduct}
        isOpen={!!inspectingProduct}
        onClose={() => setInspectingProduct(null)}
        onSave={handleSaveProductDetails}
        onApprove={handleApproveFromModal}
        onReject={handleRejectFromModal}
        isProcessing={isModalProcessing}
      />

      {/* Modale Stampa Etichette Barcode Gioielli */}
      <JewelryLabelPrinterModal
        isOpen={Boolean(labelPrinterProducts && labelPrinterProducts.length > 0)}
        onClose={() => setLabelPrinterProducts(null)}
        products={labelPrinterProducts || []}
      />
    </div>
  );
}
