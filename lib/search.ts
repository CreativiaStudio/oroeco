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
    product.category ?? "",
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

export type SearchableProduct = Pick<Product, "name" | "brand" | "sku" | "barcode"> &
  Partial<
    Pick<
      Product,
      "subcategoryLabel" | "category" | "shortDescription" | "tags" | "attributes"
    >
  >;

/**
 * Calcola uno score deterministico di rilevanza per un prodotto già candidato (0 = nessun match).
 * Priorità: codice esatto (1000) > codice parziale (600) > nome (400-450) > brand esatto (250) > brand/sottocategoria (180) > altro (100).
 */
export function scoreProductSearchMatch(
  product: SearchableProduct,
  query: string,
  options?: ProductSearchOptions,
): number {
  const needle = String(query ?? "").trim().toLowerCase();
  if (!needle) return 0;
  if (!matchesProductSearch(product, query, options)) return 0;

  const codes = [
    product.sku,
    product.barcode,
    ...(options?.variantCodes ?? []),
  ];
  if (codes.some((c) => matchesCodeExact(c, query))) {
    return 1000;
  }
  if (codes.some((c) => matchesCodeSubstring(c, query))) {
    return 600;
  }

  const nameLower = String(product.name ?? "").trim().toLowerCase();
  if (nameLower.includes(needle)) {
    return nameLower.startsWith(needle) ? 450 : 400;
  }

  const brandLower = String(product.brand ?? "").trim().toLowerCase();
  if (brandLower === needle) {
    return 250;
  }

  const subLower = String(product.subcategoryLabel ?? "").trim().toLowerCase();
  if (brandLower.includes(needle) || subLower.includes(needle)) {
    return 180;
  }

  return 100;
}

/**
 * Filtra e ordina i prodotti per rilevanza mantenendo l'ordine originale a parità di punteggio.
 */
export function rankProductSearchMatches<T extends SearchableProduct>(
  products: T[],
  query: string,
  getOptions?: (product: T) => ProductSearchOptions | undefined,
): T[] {
  const needle = String(query ?? "").trim();
  if (!needle) return [...products];

  const scored: Array<{ product: T; score: number; index: number }> = [];
  for (let index = 0; index < products.length; index += 1) {
    const product = products[index];
    const score = scoreProductSearchMatch(
      product,
      query,
      getOptions ? getOptions(product) : undefined,
    );
    if (score > 0) {
      scored.push({ product, score, index });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.product);
}
