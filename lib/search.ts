import type { Product } from "@/types/product";

export interface ProductSearchOptions {
  extraText?: Array<string | null | undefined>;
  variantCodes?: Array<string | null | undefined>;
  includeTags?: boolean;
}

/**
 * Normalizza un codice/query rimuovendo spazi, trattini e qualsiasi separatore non alfanumerico.
 */
export function normalizeCode(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Confronto esatto su codici/SKU/barcode insensibile a maiuscole e separatori.
 */
export function matchesCodeExact(
  candidate: string | null | undefined,
  query: string,
): boolean {
  const rawCandidate = String(candidate ?? "").trim().toLowerCase();
  const rawQuery = String(query ?? "").trim().toLowerCase();
  if (!rawCandidate || !rawQuery) return false;

  const normQuery = normalizeCode(rawQuery);
  if (!normQuery) return false;
  if (rawCandidate === rawQuery) return true;

  return normalizeCode(rawCandidate) === normQuery;
}

/**
 * Confronto parziale (substring) su codici/nomi file insensibile a maiuscole e separatori.
 */
export function matchesCodeSubstring(
  candidate: string | null | undefined,
  query: string,
): boolean {
  const rawCandidate = String(candidate ?? "").trim().toLowerCase();
  const rawQuery = String(query ?? "").trim().toLowerCase();
  if (!rawCandidate || !rawQuery) return false;

  const normQuery = normalizeCode(rawQuery);
  if (!normQuery) return false;
  if (rawCandidate.includes(rawQuery)) return true;

  return normalizeCode(rawCandidate).includes(normQuery);
}

/**
 * Ricerca prodotto unificata: supporta testo libero, codici/SKU/barcode senza separatori
 * (es. "1016219674" -> "10-1621-9674" e viceversa) e query multi-termine ("villeroy 1016219674").
 */
export function matchesProductSearch(
  product: Pick<Product, "name" | "brand" | "sku" | "barcode"> &
    Partial<
      Pick<
        Product,
        "subcategoryLabel" | "category" | "shortDescription" | "tags" | "attributes"
      >
    >,
  query: string,
  options?: ProductSearchOptions,
): boolean {
  const needle = String(query ?? "").trim().toLowerCase();
  if (!needle) return true;

  const normNeedle = normalizeCode(needle);
  if (!normNeedle) return false;

  const rawHaystack = [
    product.name,
    product.brand,
    product.sku,
    product.barcode,
    product.subcategoryLabel ?? "",
    ...(options?.extraText ?? []),
    ...(options?.includeTags && Array.isArray(product.tags) ? product.tags : []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (rawHaystack.includes(needle)) return true;

  const normalizedCodes = [
    product.sku,
    product.barcode,
    ...(options?.variantCodes ?? []),
  ]
    .map((c) => normalizeCode(c))
    .filter(Boolean);

  if (normalizedCodes.some((c) => c.includes(normNeedle))) {
    return true;
  }

  // Fallback per codici scritti direttamente nel nome prodotto (es. "Piatto Statement 10-1621-9674")
  if (
    normNeedle.length >= 4 &&
    /\d/.test(normNeedle) &&
    normalizeCode(product.name).includes(normNeedle)
  ) {
    return true;
  }

  const tokens = needle.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.some((t) => /[a-z]{2,}/i.test(t))) {
    const normalizedName = normalizeCode(product.name);
    return tokens.every((tok) => {
      if (rawHaystack.includes(tok)) return true;
      const normTok = normalizeCode(tok);
      if (normTok.length < 2) return false;
      if (normalizedCodes.some((c) => c.includes(normTok))) return true;
      return (
        normTok.length >= 4 &&
        /\d/.test(normTok) &&
        normalizedName.includes(normTok)
      );
    });
  }

  return false;
}
