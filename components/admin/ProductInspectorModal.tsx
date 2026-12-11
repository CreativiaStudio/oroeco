"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Barcode,
  Building2,
  Calculator,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Package,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Store,
  ThumbsDown,
  Trash2,
  X,
} from "lucide-react";
import { SmartImage } from "@/components/ui/SmartImage";
import { MediaLibrary } from "@/components/admin/MediaLibrary";
import { cn, formatPrice } from "@/lib/utils";
import { removeGalleryImageAt, sanitizeProductImages } from "@/lib/media";
import {
  getSubcategoryOptions,
  resolveCanonicalSubcategory,
  syncWatchGenderMetadata,
} from "@/lib/subcategories";
import {
  getProductVariants,
  normalizeAttributesWithVariants,
  sumVariantStock,
} from "@/lib/variants";
import type { Product, ProductCategory, ProductVariant } from "@/types/product";

interface ProductInspectorModalProps {
  product: Product | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (updatedProduct: Product) => Promise<void>;
  onApprove: (product: Product) => Promise<void>;
  onReject: (product: Product) => Promise<void>;
  isProcessing?: boolean;
}

const CATEGORY_OPTIONS: { id: ProductCategory; label: string }[] = [
  { id: "gioielli", label: "Gioielli" },
  { id: "orologi", label: "Orologi" },
  { id: "accessori", label: "Accessori" },
  { id: "casa", label: "Casa" },
  { id: "natale", label: "Natale" },
];

export function ProductInspectorModal({
  product,
  isOpen,
  onClose,
  onSave,
  onApprove,
  onReject,
  isProcessing = false,
}: ProductInspectorModalProps) {
  // Local form state cloned from product
  const [name, setName] = useState("");
  const [category, setCategory] = useState<ProductCategory>("gioielli");
  const [subcategory, setSubcategory] = useState("");
  const [subcategoryLabel, setSubcategoryLabel] = useState("");
  const [supplierCost, setSupplierCost] = useState<number>(0);
  const [markupMultiplier, setMarkupMultiplier] = useState<number>(2.2);
  const [price, setPrice] = useState<number>(0);
  const [stockQuantity, setStockQuantity] = useState<number>(1);
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");

  // Technical attributes
  const [metal, setMetal] = useState("");
  const [carats, setCarats] = useState("");
  const [stones, setStones] = useState("");
  const [weightGr, setWeightGr] = useState("");
  const [size, setSize] = useState("");
  const [material, setMaterial] = useState("");
  const [variants, setVariants] = useState<ProductVariant[]>([]);

  const [copiedBarcode, setCopiedBarcode] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [mediaPickerMode, setMediaPickerMode] = useState<"replace" | "add" | null>(null);

  // Sync state when product changes
  useEffect(() => {
    if (product) {
      setName(product.name || "");
      const initialCategory = product.category || "gioielli";
      const resolvedSub = resolveCanonicalSubcategory(
        initialCategory,
        product.subcategoryLabel || product.subcategory,
        product.subcategory,
      );
      setCategory(initialCategory);
      setSubcategory(resolvedSub.subcategory);
      setSubcategoryLabel(
        resolvedSub.subcategoryLabel || product.subcategoryLabel || "",
      );
      setSupplierCost(product.supplierCost || 0);
      setMarkupMultiplier(product.markupMultiplier || 2.2);
      setPrice(product.price || 0);
      setStockQuantity(product.stockQuantity ?? 1);
      setShortDescription(product.shortDescription || "");
      setDescription(product.description || "");
      const imgs = sanitizeProductImages(product.images ?? []);
      setGalleryImages(imgs);
      setActiveImageIndex(0);
      setImageUrl(imgs[0] || "");
      setSku(product.sku || "");
      setBarcode(product.barcode || "");

      const attrs = product.attributes || {};
      setMetal(attrs.metal || "");
      setCarats(attrs.carats || attrs.caratWeight || "");
      setStones(Array.isArray(attrs.stones) ? attrs.stones.join(", ") : "");
      setWeightGr(attrs.weightGr ? String(attrs.weightGr) : "");
      setSize(attrs.size || "");
      setMaterial(attrs.material || "");
      setVariants(getProductVariants(product));
      setSaveSuccess(false);
      setSaveError(null);
    }
  }, [product]);

  // Handle escape key
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen) {
        if (mediaPickerMode) {
          setMediaPickerMode(null);
        } else {
          onClose();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, mediaPickerMode, onClose]);

  if (!isOpen || !product) return null;

  const originalImages = sanitizeProductImages(product.images ?? []);
  const currentCleanedImages = sanitizeProductImages(galleryImages);
  const hasGalleryChanges =
    originalImages.length !== currentCleanedImages.length ||
    originalImages.some((img, idx) => img !== currentCleanedImages[idx]);

  const handleDeletePhoto = (indexToRemove: number) => {
    if (indexToRemove < 0 || indexToRemove >= galleryImages.length) return;
    if (
      galleryImages.length === 1 &&
      !window.confirm(
        "Eliminare l'ultima foto di questo prodotto? Il prodotto resterà senza immagini finché non ne aggiungerai una nuova.",
      )
    ) {
      return;
    }

    const result = removeGalleryImageAt(galleryImages, activeImageIndex, indexToRemove);
    setGalleryImages(result.images);
    setActiveImageIndex(result.activeIndex);
    setImageUrl(result.activeUrl);

    if (result.removedUrl && !result.images.includes(result.removedUrl)) {
      const fallbackVariantImage = result.images[0] || "";
      setVariants((prev) =>
        prev.map((variant) =>
          variant.image === result.removedUrl
            ? { ...variant, image: fallbackVariantImage }
            : variant,
        ),
      );
    }
  };

  // Calculations
  const taxableBase = price > 0 ? +(price / 1.22).toFixed(2) : 0;
  const vatAmount = price > 0 ? +(price - taxableBase).toFixed(2) : 0;
  const grossMargin = price > 0 && supplierCost > 0 ? +(price - supplierCost).toFixed(2) : 0;

  // Recalculate price when markup changes
  const applyMarkup = (multiplier: number) => {
    setMarkupMultiplier(multiplier);
    if (supplierCost > 0) {
      const calculated = Math.round(supplierCost * multiplier);
      setPrice(calculated);
    }
  };

  // Recalculate markup when price changes manually
  const handlePriceChange = (newPrice: number) => {
    setPrice(newPrice);
    if (supplierCost > 0 && newPrice > 0) {
      setMarkupMultiplier(+(newPrice / supplierCost).toFixed(2));
    }
  };

  // Recalculate price when cost changes
  const handleCostChange = (newCost: number) => {
    setSupplierCost(newCost);
    if (newCost > 0 && markupMultiplier > 0) {
      setPrice(Math.round(newCost * markupMultiplier));
    }
  };

  const buildUpdatedProduct = (statusOverride?: "approved" | "rejected" | "pending_approval"): Product => {
    const rawAttributes: Record<string, any> = { ...product.attributes };

    if (metal.trim()) rawAttributes.metal = metal.trim();
    else delete rawAttributes.metal;

    if (carats.trim()) {
      rawAttributes.carats = carats.trim();
      rawAttributes.caratWeight = carats.trim();
    } else {
      delete rawAttributes.carats;
      delete rawAttributes.caratWeight;
    }

    if (stones.trim()) {
      rawAttributes.stones = stones
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else {
      delete rawAttributes.stones;
    }

    const parsedWeight = parseFloat(weightGr.replace(",", "."));
    if (weightGr.trim() && Number.isFinite(parsedWeight)) {
      rawAttributes.weightGr = parsedWeight;
    } else {
      delete rawAttributes.weightGr;
    }

    if (size.trim()) rawAttributes.size = size.trim();
    else delete rawAttributes.size;

    if (material.trim()) rawAttributes.material = material.trim();
    else delete rawAttributes.material;

    if (variants.length > 0) {
      rawAttributes.variants = variants;
    } else {
      delete rawAttributes.variants;
    }

    const normalized = normalizeAttributesWithVariants(rawAttributes);
    const effectiveStock =
      normalized.totalStock !== null ? normalized.totalStock : stockQuantity;

    const resolvedSub = resolveCanonicalSubcategory(
      category,
      subcategory || subcategoryLabel,
      subcategory || product.subcategory,
    );
    const syncedWatch = syncWatchGenderMetadata(
      category,
      resolvedSub.subcategory,
      normalized.attributes,
      product.tags,
    );

    return {
      ...product,
      name: name.trim(),
      category,
      subcategory: resolvedSub.subcategory,
      subcategoryLabel: resolvedSub.subcategoryLabel,
      price,
      supplierCost,
      markupMultiplier,
      stockQuantity: effectiveStock,
      inStock: effectiveStock > 0,
      shortDescription,
      description,
      sku: sku.trim(),
      barcode: barcode.trim(),
      images: sanitizeProductImages(galleryImages),
      attributes: syncedWatch.attributes,
      tags: syncedWatch.tags,
      approvalStatus: statusOverride || product.approvalStatus || "pending_approval",
    };
  };

  const validateBeforeSubmit = (): string | null => {
    if (!name.trim()) return "Il nome del prodotto è obbligatorio.";
    if (!Number.isFinite(price) || price < 0) {
      return "Inserisci un prezzo pubblico valido (maggiore o uguale a 0).";
    }
    return null;
  };

  const handleSaveInternal = async () => {
    const validationErr = validateBeforeSubmit();
    if (validationErr) {
      setSaveError(validationErr);
      return;
    }
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const updated = buildUpdatedProduct();
      await onSave(updated);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } catch (err: any) {
      setSaveError(err?.message || "Errore durante il salvataggio su database.");
    }
  };

  const handleApproveInternal = async () => {
    const validationErr = validateBeforeSubmit();
    if (validationErr) {
      setSaveError(validationErr);
      return;
    }
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const updated = buildUpdatedProduct("approved");
      await onApprove(updated);
    } catch (err: any) {
      setSaveError(err?.message || "Errore durante la pubblicazione del prodotto.");
    }
  };

  const handleRejectInternal = async () => {
    const validationErr = validateBeforeSubmit();
    if (validationErr) {
      setSaveError(validationErr);
      return;
    }
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const updated = buildUpdatedProduct("rejected");
      await onReject(updated);
    } catch (err: any) {
      setSaveError(err?.message || "Errore durante l'impostazione Solo Cassa.");
    }
  };

  const copyBarcodeToClipboard = () => {
    if (barcode) {
      navigator.clipboard.writeText(barcode);
      setCopiedBarcode(true);
      setTimeout(() => setCopiedBarcode(false), 2000);
    }
  };

  const isPending = product.approvalStatus === "pending_approval";
  const isApproved = product.approvalStatus === "approved";
  const isRejected = product.approvalStatus === "rejected";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 lg:p-6">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative z-10 flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[#E5E0D5] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#E5E0D5] bg-[#F8F7F4] px-6 py-4">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                isApproved
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-gray-100 text-gray-800"
              }`}
            >
              {isApproved ? (
                <>
                  <Eye className="h-3.5 w-3.5 text-emerald-600" />
                  Online su E-Commerce
                </>
              ) : (
                <>
                  <EyeOff className="h-3.5 w-3.5 text-gray-500" />
                  Solo Cassa Banco (Offline)
                </>
              )}
            </span>

            <span className="text-xs uppercase tracking-[0.14em] text-graphite-soft">
              {product.brand} · {subcategoryLabel || product.subcategory}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/prodotto/${product.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-[#C5A059] hover:text-[#C5A059]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Vedi Scheda sul Sito</span>
            </Link>

            <button
              type="button"
              onClick={onClose}
              className="rounded-sm p-1.5 text-graphite-soft transition-colors hover:bg-white hover:text-ink"
              title="Chiudi (ESC)"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Colonna Sinistra: Media, Fornitore & Barcode (5 colonne) */}
            <div className="space-y-5 lg:col-span-5">
              {/* Box Galleria & Immagini Ufficiali */}
              <div className="overflow-hidden rounded-md border border-[#E5E0D5] bg-[#F8F7F4]">
                {/* Immagine Principale Attiva */}
                <div className="group relative aspect-square w-full bg-white">
                  <SmartImage
                    src={galleryImages[activeImageIndex] || imageUrl || undefined}
                    alt={name}
                    fallbackLabel={name}
                    className="h-full w-full object-cover"
                  />

                  {/* Badge Contatore Foto */}
                  <div className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 text-[0.65rem] font-medium text-white shadow backdrop-blur-sm">
                    <ImageIcon className="h-3 w-3 text-[#C5A059]" />
                    <span>
                      {galleryImages.length > 0
                        ? `Foto ${activeImageIndex + 1} di ${galleryImages.length}`
                        : "Nessuna foto"}
                    </span>
                  </div>

                  {/* Pulsante Elimina Foto Attiva */}
                  {galleryImages.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePhoto(activeImageIndex);
                      }}
                      className="absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-red-600/90 px-2.5 py-1 text-[0.65rem] font-semibold text-white shadow backdrop-blur-sm transition-colors hover:bg-red-700 cursor-pointer"
                      title={`Elimina foto ${activeImageIndex + 1}`}
                      aria-label={`Elimina foto ${activeImageIndex + 1}`}
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Elimina</span>
                    </button>
                  )}

                  {/* Frecce Navigazione Galleria (visibili se > 1 foto) */}
                  {galleryImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextIdx = activeImageIndex > 0 ? activeImageIndex - 1 : galleryImages.length - 1;
                          setActiveImageIndex(nextIdx);
                          setImageUrl(galleryImages[nextIdx]);
                        }}
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 text-ink shadow-md transition-all hover:bg-white hover:scale-110 active:scale-95 cursor-pointer"
                        title="Foto Precedente"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextIdx = activeImageIndex < galleryImages.length - 1 ? activeImageIndex + 1 : 0;
                          setActiveImageIndex(nextIdx);
                          setImageUrl(galleryImages[nextIdx]);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 text-ink shadow-md transition-all hover:bg-white hover:scale-110 active:scale-95 cursor-pointer"
                        title="Foto Successiva"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>

                {/* Carosello Miniature Galleria */}
                {galleryImages.length > 1 && (
                  <div className="border-t border-[#E5E0D5] bg-[#FAF8F5] p-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[0.65rem] font-bold uppercase tracking-wider text-graphite-soft">
                      <span>Miniature Galleria ({galleryImages.length} scatti)</span>
                      <span className="text-[#C5A059]">Clicca per vedere · × per eliminare</span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                      {galleryImages.map((img, idx) => (
                        <div
                          key={`${img}-${idx}`}
                          className="group/thumb relative h-14 w-14 shrink-0"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveImageIndex(idx);
                              setImageUrl(img);
                            }}
                            className={cn(
                              "relative h-full w-full overflow-hidden rounded border transition-all cursor-pointer",
                              activeImageIndex === idx
                                ? "border-[#C5A059] ring-2 ring-[#C5A059]/60 shadow-sm scale-105"
                                : "border-[#E5E0D5] opacity-65 hover:opacity-100 hover:border-[#C5A059]"
                            )}
                            title={`Vedi foto ${idx + 1}`}
                          >
                            <SmartImage
                              src={img}
                              alt={`${name} - foto ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute bottom-0 right-0 rounded-tl bg-black/70 px-1 font-mono text-[0.55rem] font-bold text-white">
                              {idx + 1}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeletePhoto(idx);
                            }}
                            className="absolute right-0.5 top-0.5 z-10 grid h-5 w-5 place-items-center rounded-full bg-red-600/90 text-white shadow transition-colors hover:bg-red-700 cursor-pointer"
                            title={`Elimina foto ${idx + 1}`}
                            aria-label={`Elimina foto ${idx + 1}`}
                          >
                            <X className="h-3 w-3" strokeWidth={2.5} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Editor URL Foto Attiva */}
                <div className="border-t border-[#E5E0D5] bg-white p-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                      {galleryImages.length > 0
                        ? `URL Foto Attiva (${activeImageIndex + 1} di ${galleryImages.length})`
                        : "URL Foto Prodotto"}
                    </label>
                    <span className="text-[0.65rem] font-medium text-[#C5A059]">
                      {galleryImages.length > 1
                        ? `${galleryImages.length} foto ufficiali`
                        : galleryImages.length === 1
                          ? "Singola foto"
                          : "Nessuna foto"}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => {
                      const newUrl = e.target.value;
                      setImageUrl(newUrl);
                      setGalleryImages((prev) => {
                        if (prev.length === 0) {
                          return newUrl.trim() ? [newUrl] : [];
                        }
                        const copy = [...prev];
                        copy[activeImageIndex] = newUrl;
                        return copy;
                      });
                    }}
                    placeholder="https://.../products/..."
                    className="mt-1 w-full rounded-sm border border-[#E5E0D5] bg-white px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-[#C5A059]"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setMediaPickerMode("replace")}
                      className="inline-flex items-center gap-1.5 rounded-sm bg-[#012236] px-2.5 py-1 text-[0.68rem] font-semibold text-white hover:bg-[#023352] cursor-pointer"
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-[#C5A059]" />
                      <span>Scegli da Libreria Media</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaPickerMode("add")}
                      className="inline-flex items-center gap-1 rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1 text-[0.68rem] font-medium text-ink hover:border-[#C5A059] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#C5A059]" />
                      <span>Aggiungi foto alla galleria</span>
                    </button>
                    {galleryImages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleDeletePhoto(activeImageIndex)}
                        className="inline-flex items-center gap-1 rounded-sm border border-red-200 bg-red-50 px-2.5 py-1 text-[0.68rem] font-semibold text-red-700 transition-colors hover:border-red-400 hover:bg-red-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Elimina foto</span>
                      </button>
                    )}
                  </div>
                  {hasGalleryChanges && (
                    <p className="mt-2 flex items-center gap-1.5 rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[0.68rem] font-medium text-amber-800">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>
                        Galleria modificata: clicca &quot;Salva Modifiche&quot; in basso per confermare.
                      </span>
                    </p>
                  )}
                </div>
              </div>

              {/* Provenienza Fattura & Fornitore */}
              <div className="rounded-md border border-[#E5E0D5] bg-[#F8F7F4] p-4 text-xs">
                <div className="flex items-center gap-2 text-[0.7rem] font-bold uppercase tracking-wider text-[#C5A059]">
                  <Building2 className="h-4 w-4" />
                  <span>Origine Fattura Fornitore</span>
                </div>
                <div className="mt-3 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-graphite-soft">Fornitore:</span>
                    <span className="font-semibold text-ink">{product.supplierName || product.brand}</span>
                  </div>
                  {product.invoiceRef && (
                    <div className="flex justify-between">
                      <span className="text-graphite-soft">Documento:</span>
                      <span className="flex items-center gap-1 font-mono text-[0.7rem] text-graphite">
                        <FileSpreadsheet className="h-3.5 w-3.5 text-[#C5A059]" />
                        {product.invoiceRef}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-graphite-soft">Data Rilevazione:</span>
                    <span className="text-graphite font-mono">
                      {product.createdAt ? new Date(product.createdAt).toLocaleDateString("it-IT") : "Recente"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Hardware Barcode & Cassa */}
              <div className="rounded-md border border-[#E5E0D5] bg-white p-4 text-xs shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[0.7rem] font-bold uppercase tracking-wider text-ink">
                    <Barcode className="h-4 w-4 text-[#C5A059]" />
                    <span>Barcode &amp; Cassa Aura RT</span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[0.62rem] font-bold text-emerald-700">
                    <ShieldCheck className="h-3 w-3" /> EAN-13 Pronto
                  </span>
                </div>

                <div className="mt-3 space-y-2">
                  <div>
                    <label className="text-[0.65rem] text-graphite-soft uppercase">Codice a Barre (EAN-13)</label>
                    <div className="mt-0.5 flex gap-2">
                      <input
                        type="text"
                        value={barcode}
                        onChange={(e) => setBarcode(e.target.value)}
                        className="w-full rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1.5 font-mono text-xs font-bold text-ink outline-none focus:border-[#C5A059]"
                      />
                      <button
                        type="button"
                        onClick={copyBarcodeToClipboard}
                        className="shrink-0 rounded-sm border border-[#E5E0D5] px-2 py-1 text-graphite hover:bg-[#F8F7F4]"
                        title="Copia Barcode"
                      >
                        {copiedBarcode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[0.65rem] text-graphite-soft uppercase">Codice Articolo Interno (SKU)</label>
                    <input
                      type="text"
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      className="mt-0.5 w-full rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-[#C5A059]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Colonna Destra: Dati Commerciali, Ricarico, Prezzo e Specifiche (7 colonne) */}
            <div className="space-y-5 lg:col-span-7">
              {/* Titolo & Classificazione */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                    Nome / Titolo del Prodotto
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 py-2 text-sm font-semibold text-ink outline-none focus:border-[#C5A059]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                      Macro Categoria
                    </label>
                    <select
                      value={category}
                      onChange={(e) => {
                        const nextCategory = e.target.value as ProductCategory;
                        setCategory(nextCategory);
                        const nextOptions = getSubcategoryOptions(nextCategory);
                        if (nextOptions.length > 0) {
                          setSubcategory(nextOptions[0].slug);
                          setSubcategoryLabel(nextOptions[0].label);
                        } else {
                          setSubcategory("");
                          setSubcategoryLabel("");
                        }
                      }}
                      className="mt-1 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 py-1.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                    >
                      {CATEGORY_OPTIONS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                      Sottocategoria / Tipologia
                    </label>
                    {(() => {
                      const subOptions = getSubcategoryOptions(category);
                      const hasCurrentOption = subOptions.some(
                        (opt) => opt.slug === subcategory,
                      );
                      return (
                        <select
                          value={subcategory}
                          onChange={(e) => {
                            const nextSub = e.target.value;
                            const resolved = resolveCanonicalSubcategory(
                              category,
                              nextSub,
                              nextSub,
                            );
                            setSubcategory(resolved.subcategory);
                            setSubcategoryLabel(resolved.subcategoryLabel);
                          }}
                          className="mt-1 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 py-1.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                        >
                          {subOptions.map((opt) => (
                            <option key={opt.slug} value={opt.slug}>
                              {opt.label}
                            </option>
                          ))}
                          {subcategory && !hasCurrentOption ? (
                            <option value={subcategory}>
                              {subcategoryLabel || subcategory}
                            </option>
                          ) : null}
                        </select>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Box Finanziario: Costo, Ricarico & Prezzo Pubblico (Il Cuore per Renato) */}
              <div className="rounded-md border-2 border-[#C5A059]/40 bg-gradient-to-br from-[#FDFBF7] to-[#F8F7F4] p-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-[#E5E0D5] pb-2.5">
                  <div className="flex items-center gap-2">
                    <Calculator className="h-4 w-4 text-[#C5A059]" />
                    <span className="text-xs font-bold uppercase tracking-wider text-ink">
                      Calcolo Margini &amp; Prezzo di Vendita
                    </span>
                  </div>
                  <span className="text-[0.65rem] text-graphite-soft">IVA 22% inclusa</span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-3">
                  {/* Costo Fornitore */}
                  <div>
                    <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                      Costo Ingrosso (€)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={supplierCost}
                      onChange={(e) => handleCostChange(parseFloat(e.target.value) || 0)}
                      className="mt-1 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 py-2 font-mono text-sm font-bold text-ink outline-none focus:border-[#C5A059]"
                    />
                  </div>

                  {/* Moltiplicatore Ricarico */}
                  <div>
                    <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                      Ricarico (x)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={markupMultiplier}
                      onChange={(e) => applyMarkup(parseFloat(e.target.value) || 1)}
                      className="mt-1 w-full rounded-sm border border-[#E5E0D5] bg-white px-3 py-2 font-mono text-sm font-bold text-[#C5A059] outline-none focus:border-[#C5A059]"
                    />
                  </div>

                  {/* Prezzo Pubblico */}
                  <div>
                    <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-emerald-800">
                      Prezzo Pubblico (€)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={price}
                      onChange={(e) => handlePriceChange(parseFloat(e.target.value) || 0)}
                      className="mt-1 w-full rounded-sm border-2 border-emerald-600 bg-white px-3 py-2 font-mono text-sm font-extrabold text-emerald-700 outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>

                {/* Preset Rapidi Ricarico */}
                <div className="mt-2.5 flex items-center gap-1.5 text-[0.65rem]">
                  <span className="text-graphite-soft">Preset rapidi:</span>
                  {[2.0, 2.2, 2.5, 3.0].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => applyMarkup(preset)}
                      className={`rounded px-1.5 py-0.5 font-mono font-bold transition-colors ${
                        markupMultiplier === preset
                          ? "bg-[#C5A059] text-white"
                          : "border border-[#E5E0D5] bg-white text-graphite hover:border-[#C5A059]"
                      }`}
                    >
                      {preset}x
                    </button>
                  ))}
                </div>

                {/* Scorporo IVA e Margine */}
                <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-[#E5E0D5] pt-3 text-[0.7rem]">
                  <div className="rounded bg-white p-2 border border-[#E5E0D5]/70">
                    <span className="block text-graphite-soft text-[0.62rem]">Imponibile Netto</span>
                    <span className="font-mono font-bold text-graphite">{formatPrice(taxableBase)}</span>
                  </div>
                  <div className="rounded bg-white p-2 border border-[#E5E0D5]/70">
                    <span className="block text-graphite-soft text-[0.62rem]">IVA 22%</span>
                    <span className="font-mono font-bold text-graphite">{formatPrice(vatAmount)}</span>
                  </div>
                  <div className="rounded bg-emerald-50 p-2 border border-emerald-200">
                    <span className="block text-emerald-700 text-[0.62rem] font-bold">Margine Lordo</span>
                    <span className="font-mono font-extrabold text-emerald-800">+{formatPrice(grossMargin)}</span>
                  </div>
                </div>
              </div>

              {/* Specifiche Tecniche Gioielleria / Orologeria */}
              <div className="rounded-md border border-[#E5E0D5] bg-white p-4">
                <div className="flex items-center gap-2 border-b border-[#E5E0D5] pb-2 text-xs font-bold uppercase tracking-wider text-ink">
                  <Sparkles className="h-4 w-4 text-[#C5A059]" />
                  <span>Specifiche Tecniche &amp; Attributi</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-[0.65rem] font-bold uppercase text-graphite-soft">Metallo / Titolo</label>
                    <input
                      type="text"
                      value={metal}
                      onChange={(e) => setMetal(e.target.value)}
                      placeholder="es. Oro Bianco 18 kt (750‰)"
                      className="mt-0.5 w-full rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                    />
                  </div>

                  <div>
                    <label className="text-[0.65rem] font-bold uppercase text-graphite-soft">Caratura / Pietre</label>
                    <input
                      type="text"
                      value={carats}
                      onChange={(e) => setCarats(e.target.value)}
                      placeholder="es. Diamanti 0.45 ct G-VS"
                      className="mt-0.5 w-full rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                    />
                  </div>

                  <div>
                    <label className="text-[0.65rem] font-bold uppercase text-graphite-soft">Peso Grammi</label>
                    <input
                      type="text"
                      value={weightGr}
                      onChange={(e) => setWeightGr(e.target.value)}
                      placeholder="es. 4.20 gr"
                      className="mt-0.5 w-full rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                    />
                  </div>

                  <div>
                    <label className="text-[0.65rem] font-bold uppercase text-graphite-soft">Misura / Diametro</label>
                    <input
                      type="text"
                      value={size}
                      onChange={(e) => setSize(e.target.value)}
                      placeholder="es. Misura 14 o 42 mm"
                      className="mt-0.5 w-full rounded-sm border border-[#E5E0D5] bg-[#F8F7F4] px-2.5 py-1.5 text-xs text-ink outline-none focus:border-[#C5A059]"
                    />
                  </div>
                </div>
              </div>

              {/* Varianti & Giacenze per Modello */}
              <div className="rounded-md border border-[#E5E0D5] bg-white p-4">
                <div className="flex items-center justify-between border-b border-[#E5E0D5] pb-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-ink">
                    <Package className="h-4 w-4 text-[#C5A059]" />
                    <span>Varianti &amp; Giacenze per Modello</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = variants.length + 1;
                      setVariants((prev) => [
                        ...prev,
                        {
                          id: `modello-${nextIdx}-${Date.now().toString(36).slice(-3)}`,
                          label: `Modello ${nextIdx}`,
                          image: galleryImages[0] || "",
                          stock: 0,
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 rounded-sm border border-[#C5A059] bg-[#FDFBF7] px-2.5 py-1 text-[0.65rem] font-bold text-ink transition-colors hover:bg-[#C5A059] hover:text-white"
                  >
                    <Plus className="h-3 w-3" />
                    Aggiungi Variante
                  </button>
                </div>

                {variants.length > 0 ? (
                  <div className="mt-3 space-y-2.5">
                    {variants.map((variant, vIdx) => (
                      <div
                        key={variant.id || vIdx}
                        className="flex flex-wrap items-center gap-2.5 rounded-sm border border-[#E5E0D5] bg-[#FAF8F5] p-2.5 text-xs"
                      >
                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded border border-[#E5E0D5] bg-white">
                          <SmartImage
                            src={variant.image || galleryImages[0] || undefined}
                            alt={variant.label}
                            className="h-full w-full bg-white"
                            imageClassName="object-contain"
                            sizes="48px"
                            fallbackLabel={variant.label}
                          />
                        </div>

                        <div className="min-w-[160px] flex-1 space-y-1">
                          <input
                            type="text"
                            value={variant.label}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariants((prev) =>
                                prev.map((item, idx) =>
                                  idx === vIdx ? { ...item, label: val } : item,
                                ),
                              );
                            }}
                            placeholder="Nome modello / variante"
                            className="w-full rounded-sm border border-[#E5E0D5] bg-white px-2 py-1 text-xs font-semibold text-ink outline-none focus:border-[#C5A059]"
                          />
                          <input
                            type="text"
                            value={variant.barcode || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariants((prev) =>
                                prev.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, barcode: val.trim() ? val : undefined }
                                    : item,
                                ),
                              );
                            }}
                            placeholder="Barcode dedicato (opzionale · usa barcode prodotto)"
                            className="w-full rounded-sm border border-[#E5E0D5] bg-white px-2 py-0.5 font-mono text-[0.65rem] text-graphite outline-none focus:border-[#C5A059]"
                          />
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setVariants((prev) =>
                                prev.map((item, idx) =>
                                  idx === vIdx
                                    ? { ...item, stock: Math.max(0, item.stock - 1) }
                                    : item,
                                ),
                              )
                            }
                            className="grid h-7 w-7 place-items-center rounded-sm border border-[#E5E0D5] bg-white font-bold text-graphite hover:text-red-600"
                            title="Diminuisci giacenza variante"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={variant.stock}
                            onChange={(e) => {
                              const nextQty = Math.max(0, parseInt(e.target.value, 10) || 0);
                              setVariants((prev) =>
                                prev.map((item, idx) =>
                                  idx === vIdx ? { ...item, stock: nextQty } : item,
                                ),
                              );
                            }}
                            aria-label={`Giacenza ${variant.label}`}
                            className="w-14 rounded-sm border border-[#E5E0D5] bg-white py-1 text-center font-mono text-xs font-bold text-ink outline-none focus:border-[#C5A059]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setVariants((prev) =>
                                prev.map((item, idx) =>
                                  idx === vIdx ? { ...item, stock: item.stock + 1 } : item,
                                ),
                              )
                            }
                            className="grid h-7 w-7 place-items-center rounded-sm border border-emerald-200 bg-emerald-50 font-bold text-emerald-700 hover:bg-emerald-100"
                            title="Aumenta giacenza variante"
                          >
                            +
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (
                              variants.length === 1 &&
                              !window.confirm(
                                "Rimuovere l'ultima variante e tornare a prodotto singolo?",
                              )
                            ) {
                              return;
                            }
                            setVariants((prev) => prev.filter((_, idx) => idx !== vIdx));
                          }}
                          className="rounded-sm p-1.5 text-graphite-soft transition-colors hover:bg-red-50 hover:text-red-600"
                          title="Rimuovi variante"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-[0.7rem] text-graphite-soft">
                    Nessuna variante configurata: questo articolo usa la giacenza unica qui sotto.
                  </p>
                )}
              </div>

              {/* Giacenza di Magazzino */}
              <div className="flex items-center justify-between rounded-md border border-[#E5E0D5] bg-[#F8F7F4] p-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-graphite" />
                    <span className="font-bold text-ink">
                      {variants.length > 0
                        ? "Giacenza Totale Gioielleria:"
                        : "Giacenza Iniziale Gioielleria:"}
                    </span>
                  </div>
                  {variants.length > 0 && (
                    <span className="mt-0.5 block pl-6 text-[0.65rem] text-graphite-soft">
                      Totale calcolato automaticamente dalla somma delle varianti
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    readOnly={variants.length > 0}
                    value={variants.length > 0 ? sumVariantStock(variants) : stockQuantity}
                    onChange={(e) => {
                      if (variants.length > 0) return;
                      setStockQuantity(parseInt(e.target.value, 10) || 0);
                    }}
                    className={cn(
                      "w-20 rounded-sm border border-[#E5E0D5] px-2.5 py-1 text-center font-mono font-bold text-ink outline-none",
                      variants.length > 0
                        ? "bg-[#EFECE5] text-graphite cursor-not-allowed"
                        : "bg-white focus:border-[#C5A059]",
                    )}
                  />
                  <span className="text-graphite-soft font-mono">pezzi</span>
                </div>
              </div>

              {/* Descrizione */}
              <div className="space-y-2">
                <label className="block text-[0.68rem] font-bold uppercase tracking-wider text-graphite-soft">
                  Descrizione per la Scheda E-Commerce
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-sm border border-[#E5E0D5] bg-white p-3 text-xs text-ink outline-none focus:border-[#C5A059]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer con Azioni */}
        <div className="flex shrink-0 items-center justify-between border-t border-[#E5E0D5] bg-[#F8F7F4] px-6 py-4">
          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                <Check className="h-4 w-4" /> Modifiche salvate con successo!
              </span>
            )}
            {saveError && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" /> {saveError}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSaveInternal}
              disabled={isProcessing}
              className="inline-flex items-center gap-1.5 rounded-sm border border-[#E5E0D5] bg-white px-4 py-2 text-xs font-semibold text-graphite transition-colors hover:border-[#C5A059] hover:text-[#C5A059] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Salva Modifiche
            </button>

            {isApproved ? (
              <button
                type="button"
                onClick={handleRejectInternal}
                disabled={isProcessing}
                className="inline-flex items-center gap-2 rounded-sm border border-gray-300 bg-gray-50 px-4 py-2 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50"
              >
                <EyeOff className="h-4 w-4 text-gray-500" />
                Togli dal Sito (Rendi Solo Cassa)
              </button>
            ) : (
              <button
                type="button"
                onClick={handleApproveInternal}
                disabled={isProcessing}
                className="inline-flex items-center gap-2 rounded-sm bg-emerald-700 px-5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-50"
              >
                <Eye className="h-4 w-4" />
                Pubblica sull&apos;E-Commerce
              </button>
            )}
          </div>
        </div>
      </div>

      {mediaPickerMode && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-md border border-[#E5E0D5] bg-[#F8F7F4] p-5 shadow-2xl">
            <MediaLibrary
              mode="picker"
              onClose={() => setMediaPickerMode(null)}
              onSelect={(item) => {
                if (mediaPickerMode === "add") {
                  const next = [...galleryImages, item.url];
                  setGalleryImages(next);
                  setActiveImageIndex(next.length - 1);
                  setImageUrl(item.url);
                } else {
                  setImageUrl(item.url);
                  if (galleryImages.length === 0) {
                    setGalleryImages([item.url]);
                    setActiveImageIndex(0);
                  } else {
                    const copy = [...galleryImages];
                    copy[activeImageIndex] = item.url;
                    setGalleryImages(copy);
                  }
                }
                setMediaPickerMode(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}