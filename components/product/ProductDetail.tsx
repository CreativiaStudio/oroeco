"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Check,
  Gift,
  Heart,
  Minus,
  Plus,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Truck,
  Award,
} from "lucide-react";
import { DECEMBER_PICKUP_ONLY } from "@/lib/brandPolicy";
import { SmartImage } from "@/components/ui/SmartImage";
import { cn, formatPrice } from "@/lib/utils";
import { useCartStore } from "@/store/useCartStore";
import { useWishlistStore } from "@/store/useWishlistStore";
import { InstallmentBadge } from "@/components/ui/InstallmentBadge";
import { WarrantyModal } from "@/components/product/WarrantyModal";
import { RingSizeGuideModal } from "@/components/product/RingSizeGuideModal";
import { StickyAddToCartBar } from "@/components/product/StickyAddToCartBar";
import { trackAddToCart, trackViewItem } from "@/lib/analytics";
import { getDefaultSelectedVariant, getProductVariants } from "@/lib/variants";
import type { Product, ProductVariant } from "@/types/product";

interface ProductDetailProps {
  product: Product;
}

/** Vista di dettaglio prodotto con galleria, selettore varianti, attributi, calcolo rate, garanzia e carrello. */
export function ProductDetail({ product }: ProductDetailProps) {
  const variants = getProductVariants(product);
  const hasVariants = variants.length > 0;
  const variantGroupLabel = product.attributes?.variantGroupLabel || "Modello";

  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    () => getDefaultSelectedVariant(product)?.id,
  );
  const [variantImageOverride, setVariantImageOverride] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [showWarranty, setShowWarranty] = useState(false);
  const [showRingGuide, setShowRingGuide] = useState(false);

  const selectedVariant: ProductVariant | undefined = hasVariants
    ? variants.find((v) => v.id === selectedVariantId) ?? variants[0]
    : undefined;

  const availableStock = hasVariants
    ? (selectedVariant?.stock ?? 0)
    : product.inStock
      ? product.stockQuantity
      : 0;
  const canBuy = hasVariants
    ? Boolean(selectedVariant && selectedVariant.stock > 0)
    : product.inStock && product.stockQuantity > 0;

  const addItem = useCartStore((state) => state.addItem);
  const toggleWishlist = useWishlistStore((state) => state.toggle);
  const wishlistIds = useWishlistStore((state) => state.ids);

  const inWishlist = wishlistIds.includes(product.id);

  const attributes = buildAttributes(product);

  // Sincronizza variante preselezionata al cambio prodotto e traccia view_item
  useEffect(() => {
    const def = getDefaultSelectedVariant(product);
    setSelectedVariantId(def?.id);
    if (def?.image) {
      const idx = product.images.indexOf(def.image);
      if (idx >= 0) {
        setActiveImage(idx);
        setVariantImageOverride(null);
      } else {
        setVariantImageOverride(def.image);
      }
    } else {
      setActiveImage(0);
      setVariantImageOverride(null);
    }
    setQuantity(1);
    trackViewItem(product);
  }, [product]);

  const handleSelectVariant = (variant: ProductVariant) => {
    setSelectedVariantId(variant.id);
    setQuantity(1);
    if (variant.image) {
      const idx = product.images.indexOf(variant.image);
      if (idx >= 0) {
        setActiveImage(idx);
        setVariantImageOverride(null);
      } else {
        setVariantImageOverride(variant.image);
      }
    } else {
      setVariantImageOverride(null);
    }
  };

  const handleAdd = () => {
    if (!canBuy) return;
    if (hasVariants && (!selectedVariant || selectedVariant.stock <= 0)) return;
    addItem(product, quantity, selectedVariant);
    trackAddToCart(product, quantity);
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1800);
  };

  const heroImageSrc = variantImageOverride || product.images[activeImage] || product.images[0];

  const isRing =
    product.category === "gioielli" &&
    (product.name.toLowerCase().includes("anello") ||
      product.name.toLowerCase().includes("veretta") ||
      product.name.toLowerCase().includes("solitario") ||
      product.name.toLowerCase().includes("fede") ||
      product.name.toLowerCase().includes("trilogy"));

  return (
    <>
      <div className="grid gap-10 lg:grid-cols-2 lg:items-start lg:gap-16">
        {/* Galleria */}
        <div className="flex flex-col gap-4 lg:sticky lg:top-28 lg:self-start">
          <div className="relative overflow-hidden rounded-sm border border-line bg-white">
            <SmartImage
              src={heroImageSrc}
              alt={selectedVariant ? `${product.name} — ${selectedVariant.label}` : product.name}
              className="aspect-square w-full bg-white"
              imageClassName="object-contain"
              sizes="(max-width: 1024px) 100vw, 50vw"
              priority
              fallbackLabel={product.name}
            />
          </div>

          {product.images.length > 1 ? (
            <div className="flex gap-3 overflow-x-auto pb-2 pt-1 scrollbar-thin">
              {product.images.map((image, index) => (
                <button
                  key={`${image}-${index}`}
                  type="button"
                  onClick={() => {
                    setVariantImageOverride(null);
                    setActiveImage(index);
                  }}
                  aria-label={`Immagine ${index + 1}`}
                  className={cn(
                    "relative flex-shrink-0 overflow-hidden rounded-sm border bg-white transition-all duration-200",
                    !variantImageOverride && activeImage === index
                      ? "border-gold shadow-sm ring-1 ring-gold"
                      : "border-line opacity-70 hover:border-gold hover:opacity-100",
                  )}
                >
                  <SmartImage
                    src={image}
                    alt={`${product.name} — vista ${index + 1}`}
                    className="h-20 w-20 bg-white"
                    imageClassName="object-contain"
                    sizes="80px"
                    fallbackLabel={product.name}
                  />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Informazioni */}
        <div className="flex flex-col">
          <Link
            href={`/brand/${product.brandSlug}`}
            className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-gold transition-colors hover:text-gold-bright"
          >
            {product.brand}
          </Link>
          <h1 className="mt-3 font-serif text-3xl leading-tight text-ink sm:text-4xl">
            {product.name}
          </h1>

          {product.rating ? (
            <div className="mt-4 flex items-center gap-2">
              <span className="flex items-center gap-0.5 text-gold">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Star
                    key={index}
                    className={cn(
                      "h-4 w-4",
                      index < Math.round(product.rating ?? 0)
                        ? "fill-current"
                        : "opacity-30",
                    )}
                    strokeWidth={1.4}
                  />
                ))}
              </span>
              <span className="text-xs text-graphite-soft">
                {product.rating.toFixed(1)} · {product.reviewsCount ?? 0} recensioni
              </span>
            </div>
          ) : null}

          {/* Prezzo & Rate Klarna/PayPal */}
          <div className="mt-6 flex flex-wrap items-baseline gap-3">
            <span className="font-serif text-3xl text-ink">
              {formatPrice(product.price)}
            </span>
            <span className="text-xs uppercase tracking-[0.14em] text-graphite-soft">
              IVA inclusa
            </span>
          </div>

          {hasVariants ? (
            <div className="mt-3 rounded-sm border border-[#E5E0D5] bg-[#F7F3EC] px-3.5 py-2.5 text-xs text-ink">
              <span className="font-semibold">Prezzo riferito a 1 singolo pezzo</span>
              <span className="text-graphite">
                {" "}
                · Seleziona il {variantGroupLabel.toLowerCase()} desiderato qui sotto.
              </span>
            </div>
          ) : null}

          <InstallmentBadge price={product.price} className="mt-4" />

          {/* Selettore Varianti */}
          {hasVariants && selectedVariant ? (
            <div className="mt-6 space-y-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold uppercase tracking-[0.16em] text-ink">
                  {variantGroupLabel}:{" "}
                  <span className="text-gold">{selectedVariant.label}</span>
                </span>
                <span className="text-[0.68rem] uppercase tracking-[0.14em] text-graphite-soft">
                  {variants.filter((v) => v.stock > 0).length} di {variants.length} disponibili
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {variants.map((variant) => {
                  const isSelected = variant.id === selectedVariant.id;
                  const outOfStock = variant.stock <= 0;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => handleSelectVariant(variant)}
                      aria-pressed={isSelected}
                      className={cn(
                        "group/var flex items-center gap-2.5 rounded-sm border p-2 text-left transition-all",
                        isSelected
                          ? "border-gold bg-[#FDFBF7] ring-1 ring-gold shadow-sm"
                          : "border-line bg-white hover:border-gold/60",
                        outOfStock && "opacity-55",
                      )}
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-sm border border-line/70 bg-white">
                        <SmartImage
                          src={variant.image || product.images[0]}
                          alt={variant.label}
                          className="h-full w-full bg-white"
                          imageClassName="object-contain"
                          sizes="48px"
                          fallbackLabel={variant.label}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[0.72rem] font-medium leading-tight text-ink">
                          {variant.label}
                        </p>
                        <p
                          className={cn(
                            "mt-0.5 text-[0.62rem] font-semibold uppercase tracking-[0.08em]",
                            outOfStock ? "text-red-600" : "text-emerald-700",
                          )}
                        >
                          {outOfStock ? "Esaurito" : `${variant.stock} disp.`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <p className="mt-6 text-sm leading-relaxed text-graphite">
            {product.description}
          </p>

          {/* Guida Taglie Anelli */}
          {isRing ? (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setShowRingGuide(true)}
                className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold hover:text-gold-bright transition-colors"
              >
                <Ruler className="h-4 w-4" />
                Guida alle taglie e misure anello
              </button>
            </div>
          ) : null}

          {/* Disponibilità */}
          <div className="mt-5 flex items-center gap-2 text-xs uppercase tracking-[0.16em]">
            <span
              className={cn(
                "inline-block h-2 w-2 rounded-full",
                canBuy ? "bg-green-600" : "bg-red-500",
              )}
            />
            <span className={canBuy ? "text-green-700" : "text-red-600"}>
              {hasVariants
                ? canBuy
                  ? `Disponibile · ${availableStock} ${availableStock === 1 ? "pezzo" : "pezzi"} per questo modello`
                  : "Modello momentaneamente esaurito"
                : canBuy
                  ? `Disponibile · ${product.stockQuantity} pezzi in gioielleria`
                  : "Non disponibile"}
            </span>
          </div>

          {/* Acquisto */}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <div className="inline-flex h-14 items-center rounded-sm border border-line">
              <button
                type="button"
                onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                disabled={!canBuy || quantity <= 1}
                aria-label="Diminuisci quantità"
                className="grid h-full w-12 place-items-center text-graphite transition-colors hover:text-gold disabled:opacity-40"
              >
                <Minus className="h-4 w-4" strokeWidth={1.8} />
              </button>
              <span className="w-10 text-center text-base font-medium text-ink">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() =>
                  setQuantity((value) =>
                    availableStock > 0 ? Math.min(availableStock, value + 1) : value + 1,
                  )
                }
                disabled={!canBuy || (availableStock > 0 && quantity >= availableStock)}
                aria-label="Aumenta quantità"
                className="grid h-full w-12 place-items-center text-graphite transition-colors hover:text-gold disabled:opacity-40"
              >
                <Plus className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </div>

            <button
              type="button"
              onClick={handleAdd}
              disabled={!canBuy}
              className={cn(
                "inline-flex h-14 flex-1 items-center justify-center gap-2.5 rounded-sm text-[0.74rem] font-semibold uppercase tracking-[0.2em] text-white transition-colors",
                justAdded
                  ? "bg-green-700"
                  : "bg-ink hover:bg-gold disabled:cursor-not-allowed disabled:opacity-50",
              )}
            >
              {justAdded ? (
                <>
                  <Check className="h-4 w-4" strokeWidth={2} />
                  Aggiunto al carrello
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" strokeWidth={1.8} />
                  {canBuy ? "Aggiungi al Carrello" : "Modello Esaurito"}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => toggleWishlist(product.id)}
              aria-label={
                inWishlist ? "Rimuovi dalla wishlist" : "Aggiungi alla wishlist"
              }
              className={cn(
                "grid h-14 w-14 shrink-0 place-items-center rounded-sm border transition-colors",
                inWishlist
                  ? "border-gold text-gold"
                  : "border-line text-graphite hover:border-gold hover:text-gold",
              )}
            >
              <Heart
                className={cn("h-5 w-5", inWishlist && "fill-current")}
                strokeWidth={1.6}
              />
            </button>
          </div>

          {/* Avviso ritiro in gioielleria (Dicembre) */}
          {DECEMBER_PICKUP_ONLY ? (
            <div className="mt-6 rounded-sm border border-[#DEDEDE] bg-[#F7F3EC] p-4">
              <div className="flex items-start gap-3">
                <Store className="mt-0.5 h-4 w-4 shrink-0 text-gold" strokeWidth={1.6} />
                <div className="space-y-1 text-xs leading-relaxed text-graphite">
                  <p className="font-semibold text-ink">
                    A dicembre solo ritiro in gioielleria
                  </p>
                  <p>
                    Per tutto il mese di dicembre le spedizioni sono disattive. Puoi comunque mettere questo articolo nel carrello e acquistarlo online — anche pagando a rate — per poi venire a ritirarlo da noi in Via Filippo Turati 30, a San Marzano sul Sarno.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Vantaggi & Garanzia Ufficiale */}
          <div className="mt-8 grid gap-3 border-y border-line py-6 sm:grid-cols-3">
            <div className="flex items-center gap-2.5 text-xs text-graphite">
              {DECEMBER_PICKUP_ONLY ? (
                <>
                  <Store className="h-4 w-4 text-gold" strokeWidth={1.6} />
                  Ritiro gratuito in sede
                </>
              ) : (
                <>
                  <Truck className="h-4 w-4 text-gold" strokeWidth={1.6} />
                  Spedizione assicurata
                </>
              )}
            </div>
            <div className="flex items-center gap-2.5 text-xs text-graphite">
              <Gift className="h-4 w-4 text-gold" strokeWidth={1.6} />
              Confezione regalo inclusa
            </div>
            <button
              type="button"
              onClick={() => setShowWarranty(true)}
              className="flex items-center gap-2.5 text-xs text-graphite hover:text-gold transition-colors text-left"
            >
              <ShieldCheck className="h-4 w-4 text-gold" strokeWidth={1.6} />
              <span>
                <strong className="text-ink underline decoration-gold/50">Garanzia ORO&amp;CO</strong>
              </span>
            </button>
          </div>

          {/* Attributi tecnici */}
          {attributes.length > 0 ? (
            <div className="mt-8">
              <h2 className="flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-ink">
                <BadgeCheck className="h-4 w-4 text-gold" strokeWidth={1.6} />
                Scheda tecnica
              </h2>
              <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
                {attributes.map((attribute) => (
                  <div
                    key={attribute.label}
                    className="flex items-baseline justify-between gap-4 border-b border-line/70 pb-2.5 text-sm"
                  >
                    <dt className="text-graphite-soft">{attribute.label}</dt>
                    <dd className="text-right font-medium text-ink">
                      {attribute.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <p className="mt-6 text-[0.68rem] uppercase tracking-[0.16em] text-graphite-soft">
            Cod. art. {product.sku} · EAN {product.barcode}
          </p>
        </div>
      </div>

      {/* Floating Sticky Mobile Bar */}
      <StickyAddToCartBar
        product={product}
        selectedVariant={selectedVariant}
        canBuy={canBuy}
        onAddToCart={handleAdd}
        justAdded={justAdded}
      />

      {/* Modali Luxury */}
      <WarrantyModal
        isOpen={showWarranty}
        onClose={() => setShowWarranty(false)}
        brandName={product.brand}
        productName={product.name}
      />

      <RingSizeGuideModal
        isOpen={showRingGuide}
        onClose={() => setShowRingGuide(false)}
      />
    </>
  );
}

function pickStr(raw: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = raw[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function pickBoolStr(raw: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = raw[k];
    if (v === true) return "Sì";
    if (v === false) return "No";
    if (typeof v === "string" && v.trim()) {
      const low = v.trim().toLowerCase();
      if (["true", "sì", "si", "yes"].includes(low)) return "Sì";
      if (["false", "no"].includes(low)) return "No";
      return v.trim();
    }
  }
  return undefined;
}

function buildAttributes(product: Product): { label: string; value: string }[] {
  const raw = (product.attributes ?? {}) as Record<string, unknown>;
  const rows: { label: string; value?: string }[] = [];

  switch (product.category) {
    case "gioielli": {
      const metal = pickStr(raw, "metal", "Metallo");
      const material = pickStr(raw, "material", "Materiale");
      const stones =
        Array.isArray(raw.stones) && raw.stones.length
          ? raw.stones.join(", ")
          : pickStr(raw, "Pietre", "stones");

      rows.push(
        { label: "Metallo", value: metal },
        { label: "Caratura", value: pickStr(raw, "carats", "Caratura") },
        {
          label: "Materiale",
          value:
            material &&
            (!metal || material.toLowerCase() !== metal.toLowerCase())
              ? material
              : undefined,
        },
        { label: "Pietre", value: stones },
        { label: "Taglio", value: pickStr(raw, "cut", "Taglio") },
        { label: "Peso pietra", value: pickStr(raw, "caratWeight", "Peso pietra") },
        {
          label: "Peso",
          value: raw.weightGr ? `${raw.weightGr} g` : pickStr(raw, "Peso"),
        },
        {
          label: "Misura / Dimensioni",
          value: pickStr(raw, "size", "Dimensioni", "Taglie", "Lunghezza"),
        },
        { label: "Lavorazione", value: pickStr(raw, "Lavorazione", "finish", "Finitura") },
        { label: "Chiusura", value: pickStr(raw, "Chiusura", "clasp") },
        { label: "Collezione", value: pickStr(raw, "collection", "Collezione") },
        { label: "Genere", value: pickStr(raw, "gender", "Genere") },
        { label: "Colore", value: pickStr(raw, "color", "Colore") },
        { label: "Origine", value: pickStr(raw, "origin", "Origine") },
      );
      break;
    }

    case "orologi": {
      rows.push(
        { label: "Movimento", value: pickStr(raw, "movement", "Movimento") },
        { label: "Calibro", value: pickStr(raw, "Calibro", "caliber") },
        {
          label: "Materiale cassa",
          value: pickStr(
            raw,
            "caseMaterial",
            "Materiale cassa",
            "Cassa",
            "material",
            "Materiale",
          ),
        },
        {
          label: "Diametro cassa",
          value: raw.caseDiameter
            ? `${raw.caseDiameter} mm`
            : pickStr(raw, "Diametro cassa", "Diametro"),
        },
        { label: "Spessore cassa", value: pickStr(raw, "Spessore cassa") },
        { label: "Vetro", value: pickStr(raw, "glass", "Vetro") },
        { label: "Quadrante", value: pickStr(raw, "Quadrante") },
        {
          label: "Cinturino / Bracciale",
          value: pickStr(raw, "Bracciale", "Cinturino", "strap"),
        },
        {
          label: "Impermeabilità",
          value: pickStr(raw, "waterResistance", "Impermeabilità"),
        },
        { label: "Funzioni", value: pickStr(raw, "Funzioni") },
        { label: "Collezione", value: pickStr(raw, "collection", "Collezione") },
        { label: "Genere", value: pickStr(raw, "gender", "Genere") },
        { label: "Colore", value: pickStr(raw, "color", "Colore") },
        { label: "Origine", value: pickStr(raw, "origin", "Origine") },
      );
      break;
    }

    case "accessori": {
      rows.push(
        { label: "Tipologia", value: pickStr(raw, "type", "Tipologia") },
        {
          label: "Materiale",
          value: pickStr(raw, "material", "Materiale"),
        },
        { label: "Collezione", value: pickStr(raw, "collection", "Collezione") },
        { label: "Lavorazione", value: pickStr(raw, "Lavorazione", "finish", "Finitura") },
        {
          label: "Dimensioni",
          value: pickStr(raw, "dimensions", "Dimensioni", "size"),
        },
        { label: "Colore", value: pickStr(raw, "color", "Colore") },
        { label: "Genere", value: pickStr(raw, "gender", "Genere") },
        { label: "Origine", value: pickStr(raw, "origin", "Origine") },
      );
      break;
    }

    case "casa":
    case "natale":
    default: {
      rows.push(
        { label: "Tipologia", value: pickStr(raw, "type", "Tipologia") },
        {
          label: "Materiale",
          value: pickStr(raw, "material", "Materiale"),
        },
        { label: "Collezione", value: pickStr(raw, "collection", "Collezione") },
        {
          label: "Dimensioni",
          value: pickStr(raw, "dimensions", "Dimensioni", "size"),
        },
        {
          label: "Capacità",
          value: pickStr(raw, "capacity", "Capacità", "Volume"),
        },
        { label: "Finitura", value: pickStr(raw, "finish", "Finitura") },
        { label: "Colore", value: pickStr(raw, "color", "Colore") },
        { label: "Scultore", value: pickStr(raw, "sculptor", "Scultore") },
        { label: "Peso", value: pickStr(raw, "Peso", "weight") },
        { label: "Anno di lancio", value: pickStr(raw, "Anno di lancio") },
        {
          label: "Sorgente luminosa",
          value: pickStr(raw, "Sorgente luminosa"),
        },
        { label: "Autonomia", value: pickStr(raw, "Autonomia") },
        {
          label: "Lavabile in lavastoviglie",
          value: pickBoolStr(raw, "dishwasherSafe", "Lavastoviglie"),
        },
        {
          label: "Adatto a microonde",
          value: pickBoolStr(raw, "microwaveSafe", "Microonde"),
        },
        { label: "Occasione", value: pickStr(raw, "occasion", "Occasione") },
        { label: "Progetto solidale", value: pickStr(raw, "solidale", "Progetto solidale") },
        { label: "Origine", value: pickStr(raw, "origin", "Origine") },
      );
      break;
    }
  }

  const seenLabels = new Set<string>();
  return rows
    .filter((row): row is { label: string; value: string } => {
      if (!row.value || !row.value.trim()) return false;
      if (seenLabels.has(row.label)) return false;
      seenLabels.add(row.label);
      return true;
    })
    .map((row) => ({ label: row.label, value: row.value }));
}
