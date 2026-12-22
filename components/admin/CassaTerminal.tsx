"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BadgeCheck,
  Banknote,
  Barcode,
  Calculator,
  Check,
  ChevronDown,
  Clock,
  Coins,
  CreditCard,
  FileText,
  LogOut,
  Minus,
  Percent,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  ScanBarcode,
  Search,
  Sparkles,
  Store,
  Trash2,
  User,
  X,
} from "lucide-react";
import { AuraReceiptModal } from "@/components/admin/AuraReceiptModal";
import { SdiInvoiceModal } from "@/components/admin/SdiInvoiceModal";
import { SmartImage } from "@/components/ui/SmartImage";
import { getAllProducts } from "@/lib/catalog";
import { rankProductSearchMatches } from "@/lib/search";
import { playPosBeep, useBarcodeScanner } from "@/lib/useBarcodeScanner";
import { cn, formatPrice } from "@/lib/utils";
import {
  depleteVariantStock,
  findProductAndVariantByCode,
  getCartItemKey,
  getLineDisplayName,
  getProductVariants,
  sumVariantStock,
} from "@/lib/variants";
import { useInventoryStore } from "@/store/useInventoryStore";
import {
  type CassaOperator,
  type CassaTicket,
  type CassaTicketLine,
  type DiscountMode,
  OPERATOR_PROFILES,
  type PaymentMethod,
  QUICK_DISCOUNTS,
  type SdiCustomerData,
  type SdiInvoicePayload,
  type TaxBreakdown,
} from "@/types/cassa";
import type { Product, ProductVariant } from "@/types/product";

type ScanState = "idle" | "ok" | "error";

interface Toast {
  id: number;
  tone: "success" | "error" | "info";
  title: string;
  message: string;
}

export function CassaTerminal() {
  const barcodeRef = useRef<HTMLInputElement>(null);
  const [mounted, setMounted] = useState(false);
  const [clock, setClock] = useState("");

  // Operatore attivo al banco (Renato, Patrizia, Chiara)
  const [operator, setOperator] = useState<CassaOperator>("Renato");
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);

  // Linee di vendita scontrino
  const [ticketLines, setTicketLines] = useState<CassaTicketLine[]>([]);

  // Barcode & stato scanner
  const [barcodeInput, setBarcodeInput] = useState("");
  const [scanState, setScanState] = useState<ScanState>("idle");
  const [scanMessage, setScanMessage] = useState(
    "In attesa di scansione… punta la pistola laser sul codice a barre.",
  );

  // Ricerca manuale
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [searchVisibleLimit, setSearchVisibleLimit] = useState(30);

  // Sconti negoziati
  const [discountMode, setDiscountMode] = useState<DiscountMode>("percent");
  const [discountValueStr, setDiscountValueStr] = useState("");

  // Pagamento veloce banco & calcolo resto
  const [quickPaymentMethod, setQuickPaymentMethod] = useState<PaymentMethod>("cash");
  const [cashTenderedStr, setCashTenderedStr] = useState("");

  // Modali fiscali & modale scelta variante alla scansione
  const [auraModalOpen, setAuraModalOpen] = useState(false);
  const [sdiModalOpen, setSdiModalOpen] = useState(false);
  const [pendingVariantProduct, setPendingVariantProduct] = useState<Product | null>(null);

  // Catalogo live da Supabase (/api/admin/products) con fallback sicuro
  const [liveProducts, setLiveProducts] = useState<Product[]>(() => getAllProducts());
  const [catalogLoadedLive, setCatalogLoadedLive] = useState(false);

  // Feedback Toasts
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Zustand Store Giacenze
  const getStock = useInventoryStore((state) => state.getStock);
  const batchDepleteStock = useInventoryStore((state) => state.batchDepleteStock);

  const loadLiveCatalog = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/products?status=all", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.products) && data.products.length > 0) {
        setLiveProducts(data.products);
        setCatalogLoadedLive(true);
      }
    } catch {
      // Fallback silenzioso sul catalogo locale
    }
  }, []);

  useEffect(() => {
    loadLiveCatalog();
  }, [loadLiveCatalog]);

  const quickProducts = useMemo(() => liveProducts.slice(0, 6), [liveProducts]);

  const getAvailableStockForProduct = useCallback(
    (product: Product, variantId?: string) => {
      if (variantId) {
        const variant = getProductVariants(product).find((v) => v.id === variantId);
        if (variant) return variant.stock;
      }
      return catalogLoadedLive ? product.stockQuantity : getStock(product.id);
    },
    [catalogLoadedLive, getStock],
  );

  useEffect(() => setMounted(true), []);

  // Allinea l'operatore attivo al banco con la sessione autenticata
  useEffect(() => {
    let active = true;
    fetch("/api/admin/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean; operator?: string } | null) => {
        if (!active || !data?.authenticated) return;
        const op = data.operator;
        if (op === "Renato" || op === "Patrizia" || op === "Chiara") {
          setOperator(op);
        }
      })
      .catch(() => {
        // Fallback silenzioso su Renato
      });
    return () => {
      active = false;
    };
  }, []);

  // Orologio tempo reale
  useEffect(() => {
    const tick = () =>
      setClock(
        new Intl.DateTimeFormat("it-IT", {
          weekday: "short",
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(new Date()),
      );
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const pushToast = useCallback((toast: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  // Calcolo subtotale e sconti
  const subtotal = useMemo(
    () => ticketLines.reduce((acc, line) => acc + line.lineTotal, 0),
    [ticketLines],
  );

  const itemCount = useMemo(
    () => ticketLines.reduce((acc, line) => acc + line.quantity, 0),
    [ticketLines],
  );

  const parsedDiscount = Number.parseFloat(discountValueStr.replace(",", ".")) || 0;

  const discountAmount = useMemo(() => {
    if (parsedDiscount <= 0 || subtotal <= 0) return 0;
    if (discountMode === "percent") {
      return (subtotal * Math.min(100, parsedDiscount)) / 100;
    }
    return Math.min(subtotal, parsedDiscount);
  }, [subtotal, parsedDiscount, discountMode]);

  const total = useMemo(() => Math.max(0, subtotal - discountAmount), [subtotal, discountAmount]);

  // Calcolo fiscale IVA 22% scorporata
  const taxBreakdown: TaxBreakdown = useMemo(() => {
    const taxableBase = total > 0 ? Number((total / 1.22).toFixed(2)) : 0;
    const vatAmount = total > 0 ? Number((total - taxableBase).toFixed(2)) : 0;
    return {
      subtotal,
      discountAmount,
      taxableBase,
      vatRate: 22.0,
      vatAmount,
      total,
    };
  }, [subtotal, discountAmount, total]);

  // Calcolo Resto
  const cashTendered = Number.parseFloat(cashTenderedStr.replace(",", ".")) || 0;
  const changeDue = Math.max(0, cashTendered - total);

  // Aggiunta prodotto/variante alla vendita
  const addProductToTicket = useCallback(
    (product: Product, quantity = 1, variant?: ProductVariant) => {
      const availableStock = getAvailableStockForProduct(product, variant?.id);
      if (availableStock <= 0) {
        pushToast({
          tone: "info",
          title: "Articolo esaurito a magazzino",
          message: `Attenzione: ${getLineDisplayName(product.name, variant?.label)} risulta a giacenza 0. La vendita forzerà lo scarico.`,
        });
      }

      const targetKey = getCartItemKey(product.id, variant?.id);

      setTicketLines((current) => {
        const existingIdx = current.findIndex(
          (line) => getCartItemKey(line.product.id, line.variantId) === targetKey,
        );
        if (existingIdx >= 0) {
          const updated = [...current];
          const nextQty = updated[existingIdx].quantity + quantity;
          updated[existingIdx] = {
            ...updated[existingIdx],
            quantity: nextQty,
            lineTotal: updated[existingIdx].unitPrice * nextQty,
          };
          return updated;
        }

        const newLine: CassaTicketLine = {
          product,
          quantity,
          unitPrice: product.price,
          lineDiscount: 0,
          lineTotal: product.price * quantity,
          ...(variant
            ? {
                variantId: variant.id,
                variantLabel: variant.label,
                variantImage: variant.image,
              }
            : {}),
        };
        return [...current, newLine];
      });
    },
    [getAvailableStockForProduct, pushToast],
  );

  // Selezione prodotto con apertura automatica modale varianti se > 1 modello
  const handleSelectCatalogProduct = useCallback(
    (product: Product) => {
      const variants = getProductVariants(product);
      if (variants.length > 1) {
        setPendingVariantProduct(product);
        playPosBeep(1200, 0.06);
        return;
      }
      const singleVariant = variants.length === 1 ? variants[0] : undefined;
      addProductToTicket(product, 1, singleVariant);
      playPosBeep(1200, 0.06);
      pushToast({
        tone: "success",
        title: "Articolo Aggiunto",
        message: `${product.brand} — ${getLineDisplayName(product.name, singleVariant?.label)}`,
      });
    },
    [addProductToTicket, pushToast],
  );

  // Elaborazione scansione barcode
  const handleBarcodeScanned = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      const match = findProductAndVariantByCode(liveProducts, code);
      if (match) {
        if (match.needsVariantSelection) {
          playPosBeep(1200, 0.06);
          setScanState("ok");
          setScanMessage(`Seleziona il modello per: ${match.product.name}`);
          setPendingVariantProduct(match.product);
        } else {
          addProductToTicket(match.product, 1, match.variant);
          playPosBeep(1450, 0.08);
          setScanState("ok");
          const label = getLineDisplayName(match.product.name, match.variant?.label);
          setScanMessage(`Scansionato: ${match.product.brand} — ${label} (${formatPrice(match.product.price)})`);
          pushToast({
            tone: "success",
            title: "Articolo Riconosciuto",
            message: `${label} aggiunto allo scontrino.`,
          });
        }
      } else {
        playPosBeep(450, 0.2); // Tono grave di errore
        setScanState("error");
        setScanMessage(`Codice «${code}» non trovato a catalogo.`);
        pushToast({
          tone: "error",
          title: "Codice Sconosciuto",
          message: `Nessun articolo associato a ${code}.`,
        });
      }

      window.setTimeout(() => setScanState("idle"), 1400);
    },
    [addProductToTicket, liveProducts, pushToast],
  );

  // Hook globale per pistola barcode hardware (<60ms)
  useBarcodeScanner({
    onScan: handleBarcodeScanned,
    minChars: 4,
    enabled: !auraModalOpen && !sdiModalOpen && !pendingVariantProduct,
  });

  // Scorciatoie tastiera 1..9 ed Escape per modale selezione variante
  useEffect(() => {
    if (!pendingVariantProduct) return;
    const variants = getProductVariants(pendingVariantProduct);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPendingVariantProduct(null);
        window.setTimeout(() => barcodeRef.current?.focus(), 20);
        return;
      }
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= Math.min(9, variants.length)) {
        e.preventDefault();
        const chosen = variants[num - 1];
        addProductToTicket(pendingVariantProduct, 1, chosen);
        playPosBeep(1450, 0.08);
        pushToast({
          tone: "success",
          title: "Modello Aggiunto",
          message: `${getLineDisplayName(pendingVariantProduct.name, chosen.label)}`,
        });
        setPendingVariantProduct(null);
        window.setTimeout(() => barcodeRef.current?.focus(), 20);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingVariantProduct, addProductToTicket, pushToast]);

  const changeLineQuantity = (itemKey: string, delta: number) => {
    setTicketLines((current) =>
      current.flatMap((line) => {
        if (getCartItemKey(line.product.id, line.variantId) !== itemKey) return [line];
        const next = line.quantity + delta;
        if (next <= 0) return [];
        return [
          {
            ...line,
            quantity: next,
            lineTotal: line.unitPrice * next,
          },
        ];
      }),
    );
  };

  const removeLine = (itemKey: string) => {
    setTicketLines((current) =>
      current.filter((line) => getCartItemKey(line.product.id, line.variantId) !== itemKey),
    );
  };

  const resetTicket = useCallback(() => {
    setTicketLines([]);
    setDiscountValueStr("");
    setSearchQuery("");
    setCashTenderedStr("");
    setScanMessage("In attesa di scansione… punta la pistola laser sul codice a barre.");
    barcodeRef.current?.focus();
  }, []);

  // Costruzione oggetto ticket cassa
  const currentTicket: CassaTicket = useMemo(() => {
    const saleNum = `ORC-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.floor(
      Math.random() * 8999 + 1000,
    )}`;

    return {
      id: saleNum,
      ticketNumber: saleNum,
      operator,
      items: ticketLines,
      itemCount,
      subtotal,
      discountMode,
      discountValue: parsedDiscount,
      discountAmount,
      taxBreakdown,
      total,
      paymentMethod: quickPaymentMethod,
      cashTendered,
      changeDue,
      createdAt: new Date().toISOString(),
    };
  }, [
    operator,
    ticketLines,
    itemCount,
    subtotal,
    discountMode,
    parsedDiscount,
    discountAmount,
    taxBreakdown,
    total,
    quickPaymentMethod,
    cashTendered,
    changeDue,
  ]);

  // Completamento vendita con scalo sincronizzato magazzino
  const finalizeSale = useCallback(
    (saleType: "scontrino" | "fattura", docId: string) => {
      // 1. Scalo immediato della giacenza
      const itemsToDeplete = ticketLines.map((line) => ({
        barcodeOrSku: line.product.barcode || line.product.sku,
        quantity: line.quantity,
        product: line.product,
      }));

      batchDepleteStock(itemsToDeplete, docId, operator);

      // 2. Feedback
      pushToast({
        tone: "success",
        title: saleType === "scontrino" ? "Scontrino Registrato" : "Fattura Trasmessa",
        message: `${docId} completato. Giacenze scalate per ${itemCount} articoli.`,
      });

      // 3. Aggiornamento immediato stato locale + sincronizzazione atomica su Supabase dedicato
      const soldLines = ticketLines.map((line) => ({
        productId: line.product.id,
        variantId: line.variantId,
        quantity: line.quantity,
      }));

      setLiveProducts((prev) =>
        prev.map((p) => {
          const matching = soldLines.filter((sl) => sl.productId === p.id);
          if (matching.length === 0) return p;
          const currentVariants = getProductVariants(p);
          if (currentVariants.length > 0) {
            let nextVariants = currentVariants;
            for (const m of matching) {
              nextVariants = depleteVariantStock(nextVariants, m.variantId, m.quantity).variants;
            }
            const nextTotal = sumVariantStock(nextVariants);
            return {
              ...p,
              stockQuantity: nextTotal,
              inStock: nextTotal > 0,
              attributes: {
                ...p.attributes,
                variants: nextVariants,
              },
            };
          }
          const soldQty = matching.reduce((sum, m) => sum + m.quantity, 0);
          const nextQty = Math.max(0, p.stockQuantity - soldQty);
          return { ...p, stockQuantity: nextQty, inStock: nextQty > 0 };
        }),
      );

      try {
        fetch("/api/pos/sale", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            saleNumber: docId,
            saleType: saleType === "scontrino" ? "scontrino_rt" : "fattura_sdi",
            operator,
            paymentMethod: quickPaymentMethod,
            subtotal,
            discountMode,
            discountValue: parsedDiscount,
            discountAmount,
            taxableBase: taxBreakdown.taxableBase,
            vatAmount: taxBreakdown.vatAmount,
            totalAmount: total,
            cashTendered,
            cashChange: changeDue,
            items: ticketLines.map((line) => ({
              barcode: line.product.barcode,
              sku: line.product.sku,
              name: getLineDisplayName(line.product.name, line.variantLabel),
              brand: line.product.brand,
              price: line.unitPrice,
              quantity: line.quantity,
              ...(line.variantId ? { variantId: line.variantId } : {}),
              ...(line.variantLabel ? { variantLabel: line.variantLabel } : {}),
            })),
            rtReceiptNumber: saleType === "scontrino" ? docId : undefined,
            sdiIdentifier: saleType === "fattura" ? docId : undefined,
          }),
        })
          .then(async (res) => {
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.success) {
              pushToast({
                tone: "error",
                title: "Errore sincronizzazione Database",
                message:
                  data?.error ||
                  `Vendita ${docId} registrata al banco, ma salvataggio DB fallito (HTTP ${res.status}).`,
              });
            }
            loadLiveCatalog();
          })
          .catch((err) => {
            console.warn("[Oroeco POS] Database sync deferred:", err);
            pushToast({
              tone: "error",
              title: "Errore rete Database",
              message: `Vendita ${docId} salvata in locale, sincronizzazione cloud non riuscita.`,
            });
          });
      } catch (err) {
        console.warn("[Oroeco POS] Fetch unavailable:", err);
      }

      // 4. Reset vendita
      resetTicket();
    },
    [
      ticketLines,
      batchDepleteStock,
      operator,
      itemCount,
      pushToast,
      resetTicket,
      quickPaymentMethod,
      subtotal,
      discountMode,
      parsedDiscount,
      discountAmount,
      taxBreakdown,
      total,
      cashTendered,
      changeDue,
      loadLiveCatalog,
    ],
  );

  const searchOptionsMap = useMemo(() => {
    const map = new Map<Product, { extraText: string[]; variantCodes: Array<string | null | undefined> }>();
    for (const p of liveProducts) {
      const variants = getProductVariants(p);
      map.set(p, {
        extraText: variants.map((v) => v.label),
        variantCodes: variants.map((v) => v.barcode),
      });
    }
    return map;
  }, [liveProducts]);

  useEffect(() => {
    setSearchVisibleLimit(30);
  }, [searchQuery]);

  const allSearchResults = useMemo(() => {
    if (!deferredSearchQuery.trim()) return [];
    return rankProductSearchMatches(liveProducts, deferredSearchQuery, (p) =>
      searchOptionsMap.get(p),
    );
  }, [deferredSearchQuery, liveProducts, searchOptionsMap]);

  const searchResults = useMemo(
    () => allSearchResults.slice(0, searchVisibleLimit),
    [allSearchResults, searchVisibleLimit],
  );

  const activeProfile = OPERATOR_PROFILES[operator];

  return (
    <div className="min-h-screen bg-pearl pb-16">
      {/* =========================================================================
          BARRA SUPERIORE BANCO & OPERATORE
          ========================================================================= */}
      <header className="sticky top-0 z-40 border-b border-navy-deep bg-navy text-white shadow-md">
        <div className="container-luxe flex flex-wrap items-center justify-between gap-4 py-3.5">
          {/* Logo & Bottone Ritorno */}
          <div className="flex items-center gap-3 sm:gap-4">
            <Link
              href="/"
              className="inline-flex h-10 w-10 items-center justify-center rounded-sm border border-white/20 transition-colors hover:border-gold hover:text-gold"
              aria-label="Torna allo storefront"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            </Link>
            <div className="flex items-center gap-2.5">
              <span className="grid h-10 w-10 place-items-center rounded-sm border border-gold/50 bg-navy-deep text-gold">
                <Store className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <div>
                <h1 className="font-serif text-lg leading-tight text-white">
                  Cassa Banco · ORO&amp;CO
                </h1>
                <p className="text-[0.62rem] uppercase tracking-[0.2em] text-gold-soft">
                  Via Filippo Turati, 30 · San Marzano sul Sarno (SA) · dal 1992
                </p>
              </div>
            </div>
          </div>

          {/* Selettore Operatore Ergonomico (Renato, Patrizia, Chiara) & Orologio */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Dropdown Operatore */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setOperatorMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-2.5 rounded-sm border border-white/20 bg-white/10 px-3.5 py-2 text-xs transition-colors hover:border-gold"
              >
                <User className="h-4 w-4 text-gold" />
                <span className="text-white/80">Operatore:</span>
                <strong className="font-semibold text-white">{activeProfile.name}</strong>
                <span className={cn("rounded-sm px-1.5 py-0.5 text-[0.58rem] font-bold", activeProfile.colorClass)}>
                  {activeProfile.titleBadge}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-gold-soft" />
              </button>

              {operatorMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-sm border border-line bg-white p-2 shadow-2xl z-50 text-ink">
                  <p className="px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wider text-graphite-soft">
                    Cambio Operatore Banco
                  </p>
                  {(["Renato", "Patrizia", "Chiara"] as CassaOperator[]).map((opName) => {
                    const prof = OPERATOR_PROFILES[opName];
                    const isCurrent = opName === operator;
                    return (
                      <button
                        key={opName}
                        type="button"
                        onClick={() => {
                          setOperator(opName);
                          setOperatorMenuOpen(false);
                          pushToast({
                            tone: "info",
                            title: `Operatore: ${prof.name}`,
                            message: `Sessione cassa assegnata a ${prof.role}.`,
                          });
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-xs transition-colors",
                          isCurrent ? "bg-pearl font-bold text-ink" : "hover:bg-pearl/60 text-graphite",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{prof.name}</p>
                          <p className="text-[0.62rem] text-graphite-soft truncate">{prof.role}</p>
                        </div>
                        <span className={cn("shrink-0 rounded-sm px-1.5 py-0.5 text-[0.55rem] font-bold", prof.colorClass)}>
                          {prof.titleBadge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Orologio */}
            <div className="inline-flex items-center gap-2 rounded-sm border border-white/15 bg-white/5 px-3 py-2 text-xs tracking-wider text-white">
              <Clock className="h-4 w-4 text-gold-soft" strokeWidth={1.8} />
              <span>{mounted ? clock : "—"}</span>
            </div>

            <button
              type="button"
              onClick={async () => {
                await fetch("/api/admin/auth/logout", { method: "POST" }).catch(() => null);
                window.location.href = "/admin/login";
              }}
              className="inline-flex items-center gap-1.5 rounded-sm border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-red-200 transition-colors hover:border-red-300 hover:bg-red-500/20 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={2} />
              Esci
            </button>
          </div>
        </div>
      </header>

      {/* =========================================================================
          AREA PRINCIPALE: GRIGLIA BANCO A 2 COLONNE
          ========================================================================= */}
      <main className="container-luxe grid gap-8 pt-6 lg:grid-cols-[1fr_26rem]">
        {/* =======================================================================
            COLONNA SINISTRA: HARDWARE BARCODE SCANNER & RICERCA CATALOGO
            ======================================================================= */}
        <div className="space-y-6">
          {/* SEZIONE 1: PISTOLA OTTICA BARCODE (LISTENER GLOBALE) */}
          <section className="rounded-sm border border-line bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-sm bg-navy text-gold">
                  <ScanBarcode className="h-4 w-4" strokeWidth={2} />
                </span>
                <h2 className="font-serif text-xl font-semibold text-ink">
                  Pistola Barcode Hardware
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-pearl px-3 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-graphite">
                <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
                Laser USB / BT Attivo (&lt;60ms)
              </span>
            </div>

            {/* Input ottico con feedback immediato */}
            <div
              className={cn(
                "flex items-center gap-3.5 rounded-sm border-2 px-4 py-1 transition-all",
                scanState === "ok" && "animate-flash-green border-green-500 bg-green-50",
                scanState === "error" && "border-red-400 bg-red-50",
                scanState === "idle" && "border-line focus-within:border-gold",
              )}
            >
              {scanState === "ok" ? (
                <Check className="h-6 w-6 shrink-0 text-green-600" strokeWidth={2.5} />
              ) : (
                <Barcode className="h-6 w-6 shrink-0 text-gold" strokeWidth={1.8} />
              )}
              <input
                ref={barcodeRef}
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleBarcodeScanned(barcodeInput);
                    setBarcodeInput("");
                  }
                }}
                placeholder="Punta la pistola barcode o digita il codice EAN/SKU…"
                className="h-14 flex-1 bg-transparent font-mono text-lg tracking-wider text-ink outline-none placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-graphite-soft"
              />
              {barcodeInput && (
                <button
                  type="button"
                  onClick={() => {
                    handleBarcodeScanned(barcodeInput);
                    setBarcodeInput("");
                  }}
                  className="rounded-sm bg-navy px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-gold hover:text-ink"
                >
                  Inserisci
                </button>
              )}
            </div>

            <p
              className={cn(
                "mt-3 text-sm transition-colors",
                scanState === "ok"
                  ? "font-semibold text-green-700"
                  : scanState === "error"
                    ? "font-semibold text-red-600"
                    : "text-graphite-soft",
              )}
            >
              {scanMessage}
            </p>
          </section>

          {/* SEZIONE 2: RICERCA MANUALE RAPIDA PER NOME, CODICE, BRAND */}
          <section className="rounded-sm border border-line bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-sm bg-navy text-gold">
                  <Search className="h-4 w-4" strokeWidth={2} />
                </span>
                <h2 className="font-serif text-xl font-semibold text-ink">
                  Ricerca Manuale Catalogo
                </h2>
              </div>
              <span className="text-xs text-graphite-soft">
                {liveProducts.length} articoli a catalogo
              </span>
            </div>

            <div className="flex items-center gap-3 rounded-sm border border-line px-4 focus-within:border-gold">
              <Search className="h-4 w-4 shrink-0 text-graphite-soft" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Es. «solitario», «Bulova», «anello», «Unoaerre»…"
                className="h-12 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-graphite-soft"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Pulisci ricerca"
                  className="text-graphite-soft hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Risultati ricerca */}
            {allSearchResults.length > 0 ? (
              <>
                <div className="mt-4 flex items-center justify-between text-[0.68rem] uppercase tracking-[0.14em] text-graphite-soft">
                  <span>
                    {allSearchResults.length > searchResults.length
                      ? `Mostrando ${searchResults.length} di ${allSearchResults.length} articoli`
                      : `${allSearchResults.length} articol${allSearchResults.length === 1 ? "o trovato" : "i trovati"}`}
                  </span>
                  {allSearchResults.length > searchResults.length ? (
                    <button
                      type="button"
                      onClick={() => setSearchVisibleLimit(allSearchResults.length)}
                      className="font-bold text-gold hover:text-ink"
                    >
                      Mostra tutti
                    </button>
                  ) : null}
                </div>
                <ul className="mt-2 max-h-96 divide-y divide-line overflow-y-auto rounded-sm border border-line">
                  {searchResults.map((product) => {
                    const stock = getAvailableStockForProduct(product);
                    const variantCount = getProductVariants(product).length;
                    return (
                      <li key={product.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectCatalogProduct(product)}
                          className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-pearl"
                        >
                          <div className="min-w-0">
                            <span className="block text-[0.62rem] font-bold uppercase tracking-[0.16em] text-gold">
                              {product.brand} · {product.subcategoryLabel}
                              {variantCount > 1 ? ` · ${variantCount} modelli` : ""}
                            </span>
                            <span className="block truncate font-serif text-base text-ink">
                              {product.name}
                            </span>
                            <div className="flex items-center gap-2 font-mono text-[0.65rem] text-graphite-soft">
                              <span>SKU: {product.sku}</span>
                              <span>·</span>
                              <span>EAN: {product.barcode}</span>
                              <span>·</span>
                              <span
                                className={cn(
                                  "font-sans font-semibold",
                                  stock > 0 ? "text-green-700" : "text-red-600",
                                )}
                              >
                                Giacenza: {stock} pz
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <span className="block text-sm font-bold text-ink">
                              {formatPrice(product.price)}
                            </span>
                            <span className="mt-1 inline-flex items-center gap-1 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-gold">
                              <Plus className="h-3 w-3" strokeWidth={2.5} />
                              {variantCount > 1 ? "Scegli" : "Aggiungi"}
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {allSearchResults.length > searchResults.length ? (
                  <button
                    type="button"
                    onClick={() => setSearchVisibleLimit(allSearchResults.length)}
                    className="mt-2 w-full rounded-sm border border-gold/60 bg-pearl px-3 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-gold transition-colors hover:bg-gold hover:text-white"
                  >
                    Mostra tutti i {allSearchResults.length} articoli
                  </button>
                ) : null}
              </>
            ) : searchQuery.trim() ? (
              <p className="mt-4 rounded-sm border border-line bg-pearl px-4 py-6 text-center text-sm text-graphite-soft">
                Nessun prezioso trovato per «{searchQuery}».
              </p>
            ) : (
              <div className="mt-5">
                <p className="mb-2.5 text-[0.62rem] font-bold uppercase tracking-[0.16em] text-graphite-soft">
                  Articoli Rapidi da Banco
                </p>
                <div className="flex flex-wrap gap-2">
                  {quickProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleSelectCatalogProduct(product)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-pearl px-3.5 py-1.5 text-xs text-graphite transition-colors hover:border-gold hover:bg-gold-tint/40 hover:text-ink"
                    >
                      <Plus className="h-3 w-3 text-gold" strokeWidth={2.5} />
                      <span className="truncate max-w-[140px]">{product.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* =======================================================================
            COLONNA DESTRA: SCONTRINO VENDITA, SCONTI, TOTALI & AZIONI
            ======================================================================= */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="flex max-h-[calc(100vh-6rem)] flex-col rounded-sm border border-line bg-white shadow-lg">
            {/* Intestazione Scontrino */}
            <div className="flex items-center justify-between border-b border-line bg-pearl px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-gold" />
                <h2 className="font-serif text-lg font-semibold text-ink">
                  Scontrino in Corso
                </h2>
              </div>
              <span className="rounded-full bg-navy px-3 py-1 text-[0.65rem] font-bold uppercase tracking-wider text-white">
                {itemCount} {itemCount === 1 ? "pezzo" : "pezzi"}
              </span>
            </div>

            {/* Lista Articoli */}
            <div className="flex-1 overflow-y-auto">
              {ticketLines.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                  <Calculator className="h-10 w-10 text-gold-soft" strokeWidth={1.4} />
                  <p className="font-serif text-lg text-ink">
                    Nessun articolo aggiunto
                  </p>
                  <p className="text-xs leading-relaxed text-graphite-soft max-w-xs">
                    Scansiona con la pistola barcode o usa la ricerca catalogo per avviare la vendita.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {ticketLines.map((line) => {
                    const lineKey = getCartItemKey(line.product.id, line.variantId);
                    const stock = getAvailableStockForProduct(line.product, line.variantId);
                    return (
                      <li key={lineKey} className="p-4 transition-colors hover:bg-pearl/40">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="block text-[0.6rem] font-bold uppercase tracking-[0.16em] text-gold">
                              {line.product.brand}
                            </span>
                            <p className="truncate font-serif text-sm font-medium text-ink">
                              {line.product.name}
                            </p>
                            {line.variantLabel ? (
                              <span className="mt-0.5 inline-block rounded-sm bg-gold-tint/70 px-1.5 py-0.5 text-[0.65rem] font-semibold text-ink">
                                Modello: {line.variantLabel}
                              </span>
                            ) : null}
                            <span className="mt-0.5 block font-mono text-[0.62rem] text-graphite-soft">
                              {line.product.sku} · Giacenza: {stock} pz
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(lineKey)}
                            aria-label="Rimuovi articolo"
                            className="text-graphite-soft transition-colors hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {/* Modifica Quantità */}
                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center rounded-sm border border-line">
                            <button
                              type="button"
                              onClick={() => changeLineQuantity(lineKey, -1)}
                              aria-label="Diminuisci quantità"
                              className="grid h-8 w-8 place-items-center text-graphite hover:text-gold"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-8 text-center text-xs font-bold text-ink">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => changeLineQuantity(lineKey, 1)}
                              aria-label="Aumenta quantità"
                              className="grid h-8 w-8 place-items-center text-graphite hover:text-gold"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <span className="text-sm font-bold text-ink">
                            {formatPrice(line.lineTotal)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* ===================================================================
                SEZIONE SCONTI, RIEPILOGO FISCALE & AZIONI BANCO
                =================================================================== */}
            <div className="border-t border-line p-5 bg-white">
              {/* Gestione Sconti Negoziati */}
              <div className="mb-4">
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-[0.62rem] font-bold uppercase tracking-[0.16em] text-graphite">
                    Sconto Negoziato Banco
                  </label>
                  {discountAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => setDiscountValueStr("")}
                      className="text-[0.62rem] font-semibold text-red-600 hover:underline"
                    >
                      Azzera sconto
                    </button>
                  )}
                </div>

                {/* Chips Sconto Rapido (5%, 10%, 15%, 20%, 50€, 100€) */}
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {QUICK_DISCOUNTS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => {
                        setDiscountMode(chip.mode);
                        setDiscountValueStr(chip.value.toString());
                      }}
                      className={cn(
                        "rounded-sm border px-2 py-1 text-[0.65rem] font-bold transition-all",
                        discountMode === chip.mode && parsedDiscount === chip.value
                          ? "border-gold bg-gold text-ink"
                          : "border-line bg-pearl text-graphite hover:border-gold",
                      )}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Input Sconto Personalizzato */}
                <div className="flex items-center gap-2">
                  <div className="inline-flex overflow-hidden rounded-sm border border-line">
                    <button
                      type="button"
                      onClick={() => setDiscountMode("percent")}
                      className={cn(
                        "grid h-10 w-10 place-items-center transition-colors",
                        discountMode === "percent"
                          ? "bg-navy text-white"
                          : "text-graphite hover:text-gold",
                      )}
                      aria-label="Sconto in percentuale"
                    >
                      <Percent className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountMode("amount")}
                      className={cn(
                        "grid h-10 w-10 place-items-center transition-colors",
                        discountMode === "amount"
                          ? "bg-navy text-white"
                          : "text-graphite hover:text-gold",
                      )}
                      aria-label="Sconto a valore in euro"
                    >
                      <span className="text-xs font-bold">€</span>
                    </button>
                  </div>
                  <input
                    inputMode="decimal"
                    value={discountValueStr}
                    onChange={(e) => setDiscountValueStr(e.target.value)}
                    placeholder={discountMode === "percent" ? "0 %" : "0,00 €"}
                    className="h-10 flex-1 rounded-sm border border-line px-3 text-right font-mono text-sm text-ink outline-none focus:border-gold"
                  />
                </div>
              </div>

              {/* Dettaglio Calcolo Fiscale IVA 22% */}
              <dl className="space-y-1.5 text-xs text-graphite rounded-sm border border-line bg-pearl p-3">
                <div className="flex justify-between">
                  <dt>Subtotale Lordo</dt>
                  <dd className="font-semibold text-ink">{formatPrice(subtotal)}</dd>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-red-600">
                    <dt>Sconto Negoziato</dt>
                    <dd className="font-semibold">−{formatPrice(discountAmount)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-line pt-1 text-[0.65rem] text-graphite-soft">
                  <dt>Imponibile Netto (Base IVA)</dt>
                  <dd className="font-mono">{formatPrice(taxBreakdown.taxableBase)}</dd>
                </div>
                <div className="flex justify-between text-[0.65rem] text-graphite-soft">
                  <dt>IVA al 22,00% Scorporata</dt>
                  <dd className="font-mono">{formatPrice(taxBreakdown.vatAmount)}</dd>
                </div>
                <div className="flex items-baseline justify-between border-t border-line pt-2 text-ink">
                  <dt className="font-serif text-base font-bold">Totale Cassa</dt>
                  <dd className="font-serif text-2xl font-bold text-navy">
                    {formatPrice(total)}
                  </dd>
                </div>
              </dl>

              {/* Pulsanti Azione Banco */}
              <div className="mt-4 grid gap-2.5">
                {/* 1. Batti Scontrino Fiscale Axon Aura RT */}
                <button
                  type="button"
                  disabled={ticketLines.length === 0}
                  onClick={() => setAuraModalOpen(true)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-sm bg-navy px-4 text-xs font-bold uppercase tracking-[0.14em] text-white shadow-sm transition-all hover:bg-gold hover:text-ink disabled:opacity-50"
                >
                  <Printer className="h-4 w-4" />
                  Batti Scontrino Cassa (Axon Aura RT)
                </button>

                {/* 2. Emetti Fattura Elettronica SDI 1-Click */}
                <button
                  type="button"
                  disabled={ticketLines.length === 0}
                  onClick={() => setSdiModalOpen(true)}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-sm border border-gold bg-gold-tint/40 px-4 text-xs font-bold uppercase tracking-[0.14em] text-ink transition-all hover:bg-gold hover:text-white disabled:opacity-50"
                >
                  <FileText className="h-4 w-4" />
                  Emetti Fattura Elettronica SDI 1-Click
                </button>

                {/* 3. Azzera Vendita */}
                <button
                  type="button"
                  onClick={resetTicket}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-sm text-xs font-semibold uppercase tracking-wider text-graphite-soft transition-colors hover:text-red-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Azzera scontrino
                </button>
              </div>

              <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-[0.62rem] uppercase tracking-wider text-graphite-soft">
                <BadgeCheck className="h-3.5 w-3.5 text-gold" />
                Registratore Telematico collegato · Scalo giacenze attivo
              </p>
            </div>
          </div>
        </aside>
      </main>

      {/* =========================================================================
          MODALI FISCALI: SCONTRINO AURA RT & FATTURA SDI
          ========================================================================= */}
      <AuraReceiptModal
        isOpen={auraModalOpen}
        onClose={() => setAuraModalOpen(false)}
        ticket={currentTicket}
        operator={operator}
        onConfirmPrint={(method, tendered, change) => {
          finalizeSale("scontrino", currentTicket.ticketNumber);
        }}
      />

      <SdiInvoiceModal
        isOpen={sdiModalOpen}
        onClose={() => setSdiModalOpen(false)}
        ticket={currentTicket}
        operator={operator}
        onConfirmInvoice={(cust, payload) => {
          finalizeSale("fattura", payload.invoiceNumber);
        }}
      />

      {/* =========================================================================
          MODALE SELEZIONE RAPIDA MODELLO ALLA SCANSIONE BARCODE
          ========================================================================= */}
      {pendingVariantProduct && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Annulla selezione modello"
            onClick={() => {
              setPendingVariantProduct(null);
              window.setTimeout(() => barcodeRef.current?.focus(), 20);
            }}
            className="absolute inset-0 bg-ink/65 backdrop-blur-sm"
          />
          <div className="relative z-10 w-full max-w-2xl overflow-hidden rounded-md border border-line bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-line bg-navy px-5 py-4 text-white">
              <div>
                <span className="block text-[0.62rem] font-bold uppercase tracking-[0.18em] text-gold-soft">
                  {pendingVariantProduct.brand} · SKU {pendingVariantProduct.sku} · EAN {pendingVariantProduct.barcode}
                </span>
                <h3 className="mt-0.5 font-serif text-lg text-white">
                  Seleziona Modello Scansionato
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingVariantProduct(null);
                  window.setTimeout(() => barcodeRef.current?.focus(), 20);
                }}
                className="rounded-sm p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5">
              <p className="mb-3 text-xs text-graphite">
                <strong className="text-ink">{pendingVariantProduct.name}</strong> — Clicca il modello venduto o premi il numero da tastiera (1–{Math.min(9, getProductVariants(pendingVariantProduct).length)}):
              </p>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {getProductVariants(pendingVariantProduct).map((variant, idx) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => {
                      addProductToTicket(pendingVariantProduct, 1, variant);
                      playPosBeep(1450, 0.08);
                      pushToast({
                        tone: "success",
                        title: "Modello Aggiunto",
                        message: getLineDisplayName(pendingVariantProduct.name, variant.label),
                      });
                      setPendingVariantProduct(null);
                      window.setTimeout(() => barcodeRef.current?.focus(), 20);
                    }}
                    className={cn(
                      "flex items-center gap-3 rounded-sm border p-3 text-left transition-all hover:border-gold hover:bg-pearl",
                      variant.stock <= 0 ? "border-line/70 opacity-65" : "border-line bg-white",
                    )}
                  >
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-sm bg-navy font-mono text-xs font-bold text-gold">
                      {idx + 1}
                    </span>
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-sm border border-line bg-white">
                      <SmartImage
                        src={variant.image || pendingVariantProduct.images[0]}
                        alt={variant.label}
                        className="h-full w-full bg-white"
                        imageClassName="object-contain"
                        sizes="56px"
                        fallbackLabel={variant.label}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">{variant.label}</p>
                      <p
                        className={cn(
                          "mt-0.5 text-xs font-medium",
                          variant.stock > 0 ? "text-emerald-700" : "text-red-600",
                        )}
                      >
                        Giacenza: {variant.stock} pz
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-line bg-pearl px-5 py-3 text-xs text-graphite-soft">
              <span>ESC per annullare</span>
              <span className="font-mono font-bold text-ink">
                {formatPrice(pendingVariantProduct.price)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          SISTEMA TOAST FEEDBACK
          ========================================================================= */}
      <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              "flex items-start gap-3 rounded-sm border p-4 shadow-xl text-xs transition-all",
              toast.tone === "success" && "border-green-300 bg-white text-green-950",
              toast.tone === "error" && "border-red-300 bg-white text-red-950",
              toast.tone === "info" && "border-gold/40 bg-white text-ink",
            )}
          >
            {toast.tone === "success" && (
              <Check className="h-4 w-4 shrink-0 text-green-600 mt-0.5" />
            )}
            {toast.tone === "error" && (
              <X className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
            )}
            {toast.tone === "info" && (
              <Sparkles className="h-4 w-4 shrink-0 text-gold mt-0.5" />
            )}
            <div className="min-w-0">
              <strong className="block font-semibold text-ink">{toast.title}</strong>
              <p className="mt-0.5 text-graphite leading-relaxed">{toast.message}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
