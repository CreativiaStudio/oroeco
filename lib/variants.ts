import type { Product, ProductVariant } from "@/types/product";

type ProductLike = Pick<Product, "attributes"> | { attributes?: Record<string, any> | null } | null | undefined;

function slugifyVariantId(raw: string, fallbackIndex: number): string {
  const cleaned = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || `variante-${fallbackIndex + 1}`;
}

/**
 * Estrae e normalizza le varianti di un prodotto da `attributes.variants`.
 * Garantisce `stock` intero >= 0, `id` univoco e `label`/`image` puliti.
 */
export function getProductVariants(product: ProductLike): ProductVariant[] {
  const rawList = product?.attributes?.variants;
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  const seenIds = new Set<string>();
  const normalized: ProductVariant[] = [];

  for (let i = 0; i < rawList.length; i += 1) {
    const raw = rawList[i];
    if (!raw || typeof raw !== "object") continue;

    const label = String(raw.label ?? raw.name ?? "").trim() || `Modello ${i + 1}`;
    const rawId = typeof raw.id === "string" && raw.id.trim() ? raw.id : label;
    let id = slugifyVariantId(rawId, i);
    while (seenIds.has(id)) {
      id = `${id}-${i + 1}`;
    }
    seenIds.add(id);

    const image = String(raw.image ?? "").trim();
    const stock = Math.max(0, Math.floor(Number(raw.stock) || 0));
    const barcode = typeof raw.barcode === "string" && raw.barcode.trim() ? raw.barcode.trim() : undefined;

    normalized.push({
      id,
      label,
      image,
      stock,
      ...(barcode ? { barcode } : {}),
    });
  }

  return normalized;
}

/** Verifica se il prodotto possiede almeno una variante configurata. */
export function hasProductVariants(product: ProductLike): boolean {
  return getProductVariants(product).length > 0;
}

/** Calcola la giacenza totale sommando le giacenze delle singole varianti. */
export function sumVariantStock(variants: Pick<ProductVariant, "stock">[]): number {
  return variants.reduce(
    (sum, v) => sum + Math.max(0, Math.floor(Number(v?.stock) || 0)),
    0,
  );
}

/** Restituisce la variante preselezionata (la prima disponibile, o la prima in assoluto). */
export function getDefaultSelectedVariant(product: ProductLike): ProductVariant | undefined {
  const variants = getProductVariants(product);
  if (variants.length === 0) return undefined;
  return variants.find((v) => v.stock > 0) ?? variants[0];
}

/** Chiave univoca per identificare una riga carrello o scontrino (prodotto + variante). */
export function getCartItemKey(productId: string, variantId?: string): string {
  return variantId ? `${productId}::${variantId}` : productId;
}

/** Nome leggibile per riga carrello/checkout/scontrino/Stripe. */
export function getLineDisplayName(name: string, variantLabel?: string): string {
  const cleanVariant = String(variantLabel || "").trim();
  return cleanVariant ? `${name} — ${cleanVariant}` : name;
}

/**
 * Normalizza `attributes` con `variants`: se sono presenti varianti,
 * restituisce `totalStock` coerente con la somma delle giacenze.
 */
export function normalizeAttributesWithVariants(
  attributes: Record<string, any> | null | undefined,
): {
  attributes: Record<string, any>;
  variants: ProductVariant[];
  totalStock: number | null;
} {
  const base = attributes && typeof attributes === "object" ? { ...attributes } : {};
  const variants = getProductVariants({ attributes: base });
  if (variants.length === 0) {
    if ("variants" in base) {
      delete base.variants;
    }
    return { attributes: base, variants: [], totalStock: null };
  }

  base.variants = variants;
  return {
    attributes: base,
    variants,
    totalStock: sumVariantStock(variants),
  };
}

/**
 * Scala `qty` dalla variante indicata; se `variantId` manca o non matcha
 * (es. vendita legacy senza variante), scala progressivamente dalle varianti disponibili.
 */
export function depleteVariantStock(
  variants: ProductVariant[],
  variantId: string | undefined,
  qty: number,
): {
  variants: ProductVariant[];
  totalStock: number;
  depletedVariantId?: string;
} {
  const normalizedQty = Math.max(0, Math.floor(Number(qty) || 0));
  const next = variants.map((v) => ({
    ...v,
    stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
  }));

  if (normalizedQty === 0 || next.length === 0) {
    return {
      variants: next,
      totalStock: sumVariantStock(next),
      depletedVariantId: variantId,
    };
  }

  const targetIdx = variantId ? next.findIndex((v) => v.id === variantId) : -1;
  if (targetIdx >= 0) {
    next[targetIdx] = {
      ...next[targetIdx],
      stock: Math.max(0, next[targetIdx].stock - normalizedQty),
    };
    return {
      variants: next,
      totalStock: sumVariantStock(next),
      depletedVariantId: next[targetIdx].id,
    };
  }

  // Fallback difensivo per vendite legacy prive di variantId: scala in ordine dalle disponibili
  let remaining = normalizedQty;
  let firstDepletedId: string | undefined;
  for (let i = 0; i < next.length && remaining > 0; i += 1) {
    if (next[i].stock <= 0) continue;
    const take = Math.min(next[i].stock, remaining);
    next[i] = { ...next[i], stock: next[i].stock - take };
    remaining -= take;
    if (!firstDepletedId) firstDepletedId = next[i].id;
  }

  return {
    variants: next,
    totalStock: sumVariantStock(next),
    depletedVariantId: firstDepletedId,
  };
}

function normalizeCodeValue(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export interface BarcodeLookupMatch {
  product: Product;
  variant?: ProductVariant;
  needsVariantSelection: boolean;
}

/**
 * Ricerca POS per pistola barcode o SKU:
 * - Priorità 1: barcode dedicato sulla singola variante (match esatto, poi senza separatori).
 * - Priorità 2: barcode o SKU del prodotto padre (match esatto, poi senza separatori):
 *   - >1 variante -> `needsVariantSelection: true` (apre modale scelta veloce in Cassa).
 *   - 1 variante  -> `variant: variants[0], needsVariantSelection: false`.
 *   - 0 varianti  -> `needsVariantSelection: false`.
 */
export function findProductAndVariantByCode(
  products: Product[],
  rawCode: string,
): BarcodeLookupMatch | null {
  const code = String(rawCode || "").trim().toLowerCase();
  if (!code) return null;
  const normCode = normalizeCodeValue(code);
  if (!normCode) return null;

  // Priorità 1a: match esatto barcode dedicato su singola variante
  for (const product of products) {
    const variants = getProductVariants(product);
    const matchedVariant = variants.find(
      (v) => v.barcode && v.barcode.trim().toLowerCase() === code,
    );
    if (matchedVariant) {
      return {
        product,
        variant: matchedVariant,
        needsVariantSelection: false,
      };
    }
  }

  // Priorità 1b: match normalizzato (senza separatori) su singola variante
  if (normCode) {
    for (const product of products) {
      const variants = getProductVariants(product);
      const matchedVariant = variants.find(
        (v) => v.barcode && normalizeCodeValue(v.barcode) === normCode,
      );
      if (matchedVariant) {
        return {
          product,
          variant: matchedVariant,
          needsVariantSelection: false,
        };
      }
    }
  }

  // Priorità 2a: match esatto barcode o SKU sul prodotto padre
  let matchedProduct = products.find(
    (p) =>
      String(p.barcode || "").trim().toLowerCase() === code ||
      String(p.sku || "").trim().toLowerCase() === code,
  );

  // Priorità 2b: match normalizzato (senza separatori) su barcode o SKU padre
  if (!matchedProduct && normCode) {
    matchedProduct = products.find(
      (p) =>
        normalizeCodeValue(p.barcode) === normCode ||
        normalizeCodeValue(p.sku) === normCode,
    );
  }

  if (!matchedProduct) return null;

  const variants = getProductVariants(matchedProduct);
  if (variants.length > 1) {
    return {
      product: matchedProduct,
      needsVariantSelection: true,
    };
  }
  if (variants.length === 1) {
    return {
      product: matchedProduct,
      variant: variants[0],
      needsVariantSelection: false,
    };
  }

  return {
    product: matchedProduct,
    needsVariantSelection: false,
  };
}
