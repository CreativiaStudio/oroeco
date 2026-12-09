import {
  getAllBrands,
  getAllProducts,
  getChristmasProducts,
  getFeaturedProducts,
  getProductBySlug,
  getProductsByBrand,
  getProductsByCategory,
} from "@/lib/catalog";
import {
  getPublicBrandCountsDb,
  getPublicChristmasProductsDb,
  getPublicDbProducts,
  getPublicFeaturedProductsDb,
  getPublicProductBySlugDb,
  getPublicProductsByBrandNameDb,
  getPublicProductsByCategoryDb,
  getRelatedPublicProductsDb,
  getPublicSitemapEntriesDb,
  sanitizePublicProduct,
} from "@/lib/db";
import type { Product, ProductCategory } from "@/types/product";

/**
 * Recupera i prodotti approvati per una categoria specifica (query mirata + cache 15 min).
 */
export async function getLiveProductsByCategory(
  category: ProductCategory,
): Promise<Product[]> {
  try {
    return await getPublicProductsByCategoryDb(category);
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for category:", category);
    return getProductsByCategory(category).map(sanitizePublicProduct);
  }
}

/**
 * Recupera la selezione speciale di Natale (query mirata + cache 15 min).
 */
export async function getLiveChristmasProducts(): Promise<Product[]> {
  try {
    return await getPublicChristmasProductsDb();
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for Christmas products");
    return getChristmasProducts().map(sanitizePublicProduct);
  }
}

/**
 * Recupera i prodotti approvati di un brand (risolvendo il nome esatto per query mirata + cache 15 min).
 */
export async function getLiveProductsByBrand(brandSlugOrName: string): Promise<Product[]> {
  const needle = brandSlugOrName.toLowerCase();
  try {
    const knownBrand = getAllBrands().find(
      (b) => b.slug.toLowerCase() === needle || b.name.toLowerCase() === needle,
    );
    if (knownBrand) {
      const byExactName = await getPublicProductsByBrandNameDb(knownBrand.name);
      if (byExactName.length > 0) return byExactName;
    }
    const all = await getPublicDbProducts();
    return all.filter(
      (p) =>
        (p.brandSlug === needle || p.brand.toLowerCase() === needle) &&
        p.approvalStatus === "approved",
    );
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for brand:", brandSlugOrName);
    return getProductsByBrand(brandSlugOrName).map(sanitizePublicProduct);
  }
}

/**
 * Recupera un singolo prodotto per slug (query da 1 riga ~1.6 KB + React/Next Data Cache).
 */
export async function getLiveProductBySlug(slug: string): Promise<Product | undefined> {
  try {
    return await getPublicProductBySlugDb(slug);
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for slug:", slug);
    const local = getProductBySlug(slug);
    return local ? sanitizePublicProduct(local) : undefined;
  }
}

/**
 * Recupera max N prodotti correlati della stessa categoria (query mirata ~6 KB invece di 1.4 MB).
 */
export async function getLiveRelatedProducts(
  category: ProductCategory,
  excludeId: string,
  limit = 4,
): Promise<Product[]> {
  try {
    return await getRelatedPublicProductsDb(category, excludeId, limit);
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for related products:", category);
    return getProductsByCategory(category)
      .filter((item) => item.id !== excludeId)
      .slice(0, limit)
      .map(sanitizePublicProduct);
  }
}

/**
 * Recupera tutti i prodotti approvati per la vista API pubblica / Merchant Feed (cachato per chunk).
 */
export async function getLiveAllApprovedProducts(): Promise<Product[]> {
  try {
    const all = await getPublicDbProducts();
    return all.filter((p) => p.approvalStatus === "approved");
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for all approved products");
    return getAllProducts().map(sanitizePublicProduct);
  }
}

/**
 * Recupera una selezione leggera (default 40 righe ~65 KB) per la home al posto dell'intero catalogo.
 */
export async function getLiveHomeProducts(limit = 40): Promise<Product[]> {
  try {
    return await getPublicFeaturedProductsDb(limit);
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for home products");
    const featured = getFeaturedProducts().map(sanitizePublicProduct);
    return (featured.length > 0 ? featured : getAllProducts().slice(0, limit).map(sanitizePublicProduct));
  }
}

/**
 * Recupera i prodotti in evidenza per la home (query mirata ~65 KB).
 */
export async function getLiveFeaturedProducts(): Promise<Product[]> {
  try {
    const rows = await getPublicFeaturedProductsDb(40);
    return rows.filter((p) => p.isFeatured && p.approvalStatus === "approved");
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for featured products");
    return getFeaturedProducts().map(sanitizePublicProduct);
  }
}

/**
 * Conteggio leggero dei prodotti approvati per brandSlug (~20 KB al posto di 1.4 MB).
 */
export async function getLiveBrandCounts(): Promise<Record<string, number>> {
  try {
    return await getPublicBrandCountsDb();
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for brand counts");
    const counts: Record<string, number> = {};
    for (const p of getAllProducts()) {
      counts[p.brandSlug] = (counts[p.brandSlug] || 0) + 1;
    }
    return counts;
  }
}

/**
 * Voci minimali per sitemap.xml (solo slug, brandSlug, updatedAt).
 */
export async function getLiveSitemapEntries(): Promise<
  Array<{ slug: string; brandSlug: string; updatedAt: string | null }>
> {
  try {
    return await getPublicSitemapEntriesDb();
  } catch {
    console.warn("[LiveCatalog] Supabase fallback to local for sitemap entries");
    return getAllProducts().map((p) => ({
      slug: p.slug,
      brandSlug: p.brandSlug,
      updatedAt: p.createdAt || null,
    }));
  }
}
