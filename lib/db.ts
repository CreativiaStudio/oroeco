import { cache } from "react";
import { unstable_cache } from "next/cache";
import { getCachedServiceSupabase, getServiceSupabase } from "@/lib/supabase";
import { sanitizeProductImages } from "@/lib/media";
import {
  resolveCanonicalSubcategory,
  syncWatchGenderMetadata,
} from "@/lib/subcategories";
import {
  depleteVariantStock,
  normalizeAttributesWithVariants,
  sumVariantStock,
} from "@/lib/variants";
import type { Product, ProductCategory, Brand } from "@/types/product";
import type { InventoryMovementType, InventoryTransaction } from "@/types/cassa";

export const CATALOG_CACHE_TAG = "catalog";
export const CATALOG_CACHE_SECONDS = 900;
const PUBLIC_CACHE_PAGE_SIZE = 400;

const VALID_MOVEMENT_TYPES: ReadonlySet<InventoryMovementType> = new Set([
  "pos_instore_sale",
  "ecom_online_sale",
  "restock",
  "manual_adjustment",
  "return_restock",
  "return_damaged",
]);

function normalizeMovementType(raw: unknown): InventoryMovementType {
  if (typeof raw === "string" && VALID_MOVEMENT_TYPES.has(raw as InventoryMovementType)) {
    return raw as InventoryMovementType;
  }
  return "manual_adjustment";
}

const INVENTORY_TX_COLUMNS =
  "id,product_id,sku,barcode,product_name,change_quantity,previous_quantity,new_quantity,movement_type,reference_id,operator,notes,created_at";

/**
 * Fetch recent inventory audit transactions from Supabase.
 */
export async function getDbInventoryTransactions(
  limit = 500,
): Promise<InventoryTransaction[]> {
  const serviceClient = getServiceSupabase();
  const { data, error } = await serviceClient
    .from("oroeco_inventory_transactions")
    .select(INVENTORY_TX_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("Error fetching inventory transactions from Supabase:", error);
    return [];
  }

  return (data || []).map((row: any) => ({
    id: String(row.id),
    productId: String(row.product_id || ""),
    sku: String(row.sku || ""),
    barcode: String(row.barcode || ""),
    productName: String(row.product_name || ""),
    changeQuantity: Number(row.change_quantity || 0),
    previousQuantity: Number(row.previous_quantity || 0),
    newQuantity: Number(row.new_quantity || 0),
    movementType: normalizeMovementType(row.movement_type),
    referenceId: String(row.reference_id || ""),
    operator: String(row.operator || "Renato"),
    notes: row.notes || undefined,
    timestamp: String(row.created_at || new Date().toISOString()),
  }));
}

const PUBLIC_PRODUCT_COLUMNS = [
  "id",
  "slug",
  "name",
  "brand_name",
  "category",
  "subcategory",
  "subcategory_label",
  "price",
  "compare_at_price",
  "images",
  "description",
  "short_description",
  "in_stock",
  "stock_quantity",
  "barcode",
  "sku",
  "attributes",
  "tags",
  "is_featured",
  "is_new",
  "is_christmas",
  "approval_status",
  "created_at",
].join(",");

const ADMIN_PRODUCT_COLUMNS = `${PUBLIC_PRODUCT_COLUMNS},supplier_cost,markup_multiplier,supplier_name,invoice_ref`;

function buildBrandSlug(brandName: unknown): string {
  if (typeof brandName !== "string" || !brandName.trim()) return "";
  return brandName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function mapDbRowToProduct(p: any, includePrivateFields: boolean): Product {
  const base: Product = {
    id: p.id,
    slug: p.slug,
    name: p.name,
    brand: p.brand_name,
    brandSlug: buildBrandSlug(p.brand_name),
    category: p.category,
    subcategory: p.subcategory,
    subcategoryLabel: p.subcategory_label,
    price: Number(p.price),
    ...(p.compare_at_price ? { compareAtPrice: Number(p.compare_at_price) } : {}),
    currency: "EUR",
    images: p.images || [],
    description: p.description || "",
    shortDescription: p.short_description || "",
    inStock: p.in_stock,
    stockQuantity: p.stock_quantity,
    barcode: p.barcode,
    sku: p.sku,
    attributes: p.attributes || {},
    tags: p.tags || [],
    isFeatured: p.is_featured,
    isNew: p.is_new,
    isChristmas: p.is_christmas,
    approvalStatus: p.approval_status || "approved",
    createdAt: p.created_at,
  };

  if (!includePrivateFields) {
    return base;
  }

  return {
    ...base,
    supplierCost: p.supplier_cost ? Number(p.supplier_cost) : undefined,
    markupMultiplier: p.markup_multiplier ? Number(p.markup_multiplier) : undefined,
    supplierName: p.supplier_name || undefined,
    invoiceRef: p.invoice_ref || undefined,
  };
}

/** Rimuove qualsiasi dato gestionale riservato (costi fornitore, ricarichi, fatture) per lo storefront pubblico. */
export function sanitizePublicProduct(product: Product): Product {
  const clean: Product = {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    brandSlug: product.brandSlug,
    category: product.category,
    subcategory: product.subcategory,
    subcategoryLabel: product.subcategoryLabel,
    price: product.price,
    currency: product.currency,
    images: product.images,
    description: product.description,
    shortDescription: product.shortDescription,
    inStock: product.inStock,
    stockQuantity: product.stockQuantity,
    barcode: product.barcode,
    sku: product.sku,
    attributes: product.attributes,
    tags: product.tags,
    isFeatured: product.isFeatured,
    isNew: product.isNew,
    isChristmas: product.isChristmas,
    approvalStatus: product.approvalStatus,
    createdAt: product.createdAt,
  };
  if (product.compareAtPrice !== undefined) clean.compareAtPrice = product.compareAtPrice;
  if (product.rating !== undefined) clean.rating = product.rating;
  if (product.reviewsCount !== undefined) clean.reviewsCount = product.reviewsCount;
  return clean;
}

/**
 * Fetch all brands from dedicated Supabase instance (server-side service role).
 */
export async function getDbBrands(): Promise<Brand[]> {
  const serviceClient = getServiceSupabase();
  const { data, error } = await serviceClient
    .from("oroeco_brands")
    .select("*")
    .eq("is_active", true)
    .order("display_order", { ascending: true });

  if (error || !data) {
    console.error("Error fetching brands from Supabase:", error);
    return [];
  }

  return data.map((b) => ({
    id: b.id,
    slug: b.slug,
    name: b.name,
    country: b.country,
    description: b.description,
    categories: [],
  }));
}

/**
 * Helper interno per scaricare un blocco paginato (400 righe max per restare ben sotto il
 * limite di 2 MB per chiave di Next Data Cache) di prodotti pubblici approvati.
 */
async function queryPublicProductsPage(
  pageIndex: number,
  buildFilter?: (q: any) => any,
): Promise<Product[]> {
  const serviceClient = getCachedServiceSupabase();
  const from = pageIndex * PUBLIC_CACHE_PAGE_SIZE;
  const to = from + PUBLIC_CACHE_PAGE_SIZE - 1;
  let query = serviceClient
    .from("oroeco_products")
    .select(PUBLIC_PRODUCT_COLUMNS)
    .eq("approval_status", "approved");

  if (buildFilter) {
    query = buildFilter(query);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    console.error("Error fetching cached public products page from Supabase:", error);
    throw error;
  }

  return (data || []).map((p) => mapDbRowToProduct(p, false));
}

const getCachedPublicChunk = unstable_cache(
  async (pageIndex: number) => queryPublicProductsPage(pageIndex),
  ["oroeco-public-products-chunk-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

const getCachedCategoryChunk = unstable_cache(
  async (category: string, pageIndex: number) =>
    queryPublicProductsPage(pageIndex, (q) => q.eq("category", category)),
  ["oroeco-public-category-chunk-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

const getCachedChristmasChunk = unstable_cache(
  async (pageIndex: number) =>
    queryPublicProductsPage(pageIndex, (q) => q.or("is_christmas.eq.true,category.eq.natale")),
  ["oroeco-public-christmas-chunk-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

const getCachedBrandNameChunk = unstable_cache(
  async (brandName: string, pageIndex: number) =>
    queryPublicProductsPage(pageIndex, (q) => q.ilike("brand_name", brandName)),
  ["oroeco-public-brand-chunk-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

async function collectPagedCachedChunks(
  fetchChunk: (pageIndex: number) => Promise<Product[]>,
): Promise<Product[]> {
  const all: Product[] = [];
  for (let pageIndex = 0; pageIndex < 25; pageIndex += 1) {
    const chunk = await fetchChunk(pageIndex);
    if (!chunk || chunk.length === 0) break;
    all.push(...chunk);
    if (chunk.length < PUBLIC_CACHE_PAGE_SIZE) break;
  }
  return all;
}

/**
 * Fetch ONLY approved public products using explicit non-sensitive column projection,
 * cached per blocchi da 400 righe su Next Data Cache (tag "catalog").
 */
export async function getPublicDbProducts(): Promise<Product[]> {
  return collectPagedCachedChunks((pageIndex) => getCachedPublicChunk(pageIndex));
}

const getCachedPublicProductBySlugInternal = unstable_cache(
  async (slug: string): Promise<Product | null> => {
    const serviceClient = getCachedServiceSupabase();
    const { data, error } = await serviceClient
      .from("oroeco_products")
      .select(PUBLIC_PRODUCT_COLUMNS)
      .eq("slug", slug)
      .eq("approval_status", "approved")
      .maybeSingle();

    if (error) {
      console.error("Error fetching single public product from Supabase:", error);
      throw error;
    }

    return data ? mapDbRowToProduct(data, false) : null;
  },
  ["oroeco-public-product-by-slug-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

/**
 * Query single approved product by slug (1.6 KB instead of full 1.4 MB catalog).
 * Deduplicated per request with React cache() and cached globally with unstable_cache.
 */
export const getPublicProductBySlugDb = cache(
  async (slug: string): Promise<Product | undefined> => {
    const normalized = String(slug || "").trim();
    if (!normalized) return undefined;
    const product = await getCachedPublicProductBySlugInternal(normalized);
    return product ?? undefined;
  },
);

const getCachedRelatedProductsInternal = unstable_cache(
  async (category: string, excludeId: string, limit: number): Promise<Product[]> => {
    const serviceClient = getCachedServiceSupabase();
    const { data, error } = await serviceClient
      .from("oroeco_products")
      .select(PUBLIC_PRODUCT_COLUMNS)
      .eq("category", category)
      .eq("approval_status", "approved")
      .neq("id", excludeId)
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("Error fetching related public products from Supabase:", error);
      throw error;
    }

    return (data || []).map((p) => mapDbRowToProduct(p, false));
  },
  ["oroeco-public-related-products-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

export async function getRelatedPublicProductsDb(
  category: string,
  excludeId: string,
  limit = 4,
): Promise<Product[]> {
  return getCachedRelatedProductsInternal(category, excludeId, limit);
}

const getCachedFeaturedHomeProductsInternal = unstable_cache(
  async (limit: number): Promise<Product[]> => {
    const serviceClient = getCachedServiceSupabase();
    const { data, error } = await serviceClient
      .from("oroeco_products")
      .select(PUBLIC_PRODUCT_COLUMNS)
      .eq("approval_status", "approved")
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("Error fetching featured home products from Supabase:", error);
      throw error;
    }

    return (data || []).map((p) => mapDbRowToProduct(p, false));
  },
  ["oroeco-public-home-featured-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

export async function getPublicFeaturedProductsDb(limit = 40): Promise<Product[]> {
  return getCachedFeaturedHomeProductsInternal(limit);
}

export async function getPublicProductsByCategoryDb(category: string): Promise<Product[]> {
  return collectPagedCachedChunks((pageIndex) => getCachedCategoryChunk(category, pageIndex));
}

export async function getPublicChristmasProductsDb(): Promise<Product[]> {
  return collectPagedCachedChunks((pageIndex) => getCachedChristmasChunk(pageIndex));
}

export async function getPublicProductsByBrandNameDb(brandName: string): Promise<Product[]> {
  const cleanName = String(brandName || "").trim();
  if (!cleanName) return [];
  return collectPagedCachedChunks((pageIndex) => getCachedBrandNameChunk(cleanName, pageIndex));
}

export const getPublicBrandCountsDb = unstable_cache(
  async (): Promise<Record<string, number>> => {
    const serviceClient = getCachedServiceSupabase();
    const PAGE_SIZE = 1000;
    const counts: Record<string, number> = {};

    for (let offset = 0; offset < 10000; offset += PAGE_SIZE) {
      const { data, error } = await serviceClient
        .from("oroeco_products")
        .select("brand_name")
        .eq("approval_status", "approved")
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error("Error fetching public brand counts from Supabase:", error);
        throw error;
      }
      if (!data || data.length === 0) break;
      for (const row of data) {
        const slug = buildBrandSlug(row.brand_name);
        if (slug) counts[slug] = (counts[slug] || 0) + 1;
      }
      if (data.length < PAGE_SIZE) break;
    }

    return counts;
  },
  ["oroeco-public-brand-counts-v2"],
  { revalidate: CATALOG_CACHE_SECONDS, tags: [CATALOG_CACHE_TAG] },
);

export const getPublicSitemapEntriesDb = unstable_cache(
  async (): Promise<Array<{ slug: string; brandSlug: string; updatedAt: string | null }>> => {
    const serviceClient = getCachedServiceSupabase();
    const PAGE_SIZE = 1000;
    const entries: Array<{ slug: string; brandSlug: string; updatedAt: string | null }> = [];

    for (let offset = 0; offset < 10000; offset += PAGE_SIZE) {
      const { data, error } = await serviceClient
        .from("oroeco_products")
        .select("slug,brand_name,updated_at")
        .eq("approval_status", "approved")
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.error("Error fetching sitemap entries from Supabase:", error);
        throw error;
      }
      if (!data || data.length === 0) break;
      for (const row of data) {
        if (!row.slug) continue;
        entries.push({
          slug: String(row.slug),
          brandSlug: buildBrandSlug(row.brand_name),
          updatedAt: row.updated_at ? String(row.updated_at) : null,
        });
      }
      if (data.length < PAGE_SIZE) break;
    }

    return entries;
  },
  ["oroeco-public-sitemap-entries-v2"],
  { revalidate: 3600, tags: [CATALOG_CACHE_TAG] },
);

/**
 * Fetch all products (including Solo Cassa and supplier costs) — RESERVED FOR AUTHENTICATED ADMIN API ONLY.
 */
const getCachedAdminProductsChunk = unstable_cache(
  async (pageIndex: number): Promise<Product[]> => {
    const serviceClient = getCachedServiceSupabase();
    const from = pageIndex * PUBLIC_CACHE_PAGE_SIZE;
    const to = from + PUBLIC_CACHE_PAGE_SIZE - 1;
    const { data, error } = await serviceClient
      .from("oroeco_products")
      .select(ADMIN_PRODUCT_COLUMNS)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("Error fetching admin products chunk from Supabase:", error);
      throw error;
    }

    return (data || []).map((p) => mapDbRowToProduct(p, true));
  },
  ["oroeco-admin-products-chunk-v1"],
  { revalidate: 120, tags: [CATALOG_CACHE_TAG] },
);

/**
 * Fetch ALL products from dedicated Supabase instance (paginated 400-row cached chunks)
 * avoiding repeated full-catalog egress while staying under Next's 2 MB cache key limit.
 */
export async function getDbProducts(): Promise<Product[]> {
  const allProducts: Product[] = [];
  for (let page = 0; page < 25; page++) {
    try {
      const chunk = await getCachedAdminProductsChunk(page);
      if (chunk.length === 0) break;
      allProducts.push(...chunk);
      if (chunk.length < PUBLIC_CACHE_PAGE_SIZE) break;
    } catch {
      if (allProducts.length === 0) return [];
      break;
    }
  }
  return allProducts;
}

/**
 * Scala le giacenze delle singole varianti su `oroeco_products.attributes.variants`
 * aggregando più righe dello stesso prodotto nello stesso scontrino/ordine
 * in sequenza sullo stesso array, così nessuna variante viene sovrascritta.
 */
export async function depleteProductVariantsDb(
  items: Array<{
    barcode?: string;
    sku: string;
    variantId?: string;
    quantity: number;
  }>,
) {
  if (!Array.isArray(items) || items.length === 0) return;
  const serviceClient = getServiceSupabase();

  const groupedByProductKey = new Map<
    string,
    { barcode?: string; sku: string; entries: Array<{ variantId?: string; quantity: number }> }
  >();

  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item?.quantity) || 0));
    if (qty <= 0) continue;
    const sku = String(item?.sku || "").trim();
    const barcode = item?.barcode ? String(item.barcode).trim() : undefined;
    const key = sku || barcode || "";
    if (!key) continue;

    const existing = groupedByProductKey.get(key) || {
      barcode,
      sku,
      entries: [],
    };
    existing.entries.push({
      variantId: item?.variantId ? String(item.variantId).trim() : undefined,
      quantity: qty,
    });
    groupedByProductKey.set(key, existing);
  }

  for (const group of groupedByProductKey.values()) {
    let prodRow: { id: string; attributes: Record<string, any> | null } | null = null;

    if (group.sku) {
      const { data } = await serviceClient
        .from("oroeco_products")
        .select("id,attributes")
        .eq("sku", group.sku)
        .maybeSingle();
      if (data) prodRow = data;
    }

    if (!prodRow && group.barcode) {
      const { data } = await serviceClient
        .from("oroeco_products")
        .select("id,attributes")
        .eq("barcode", group.barcode)
        .maybeSingle();
      if (data) prodRow = data;
    }

    if (!prodRow) continue;

    const normalized = normalizeAttributesWithVariants(prodRow.attributes);
    if (normalized.variants.length === 0) continue;

    let currentVariants = normalized.variants;
    for (const entry of group.entries) {
      const depleted = depleteVariantStock(currentVariants, entry.variantId, entry.quantity);
      currentVariants = depleted.variants;
    }

    const nextTotal = sumVariantStock(currentVariants);
    const nextAttributes = {
      ...normalized.attributes,
      variants: currentVariants,
    };

    const { error: updateErr } = await serviceClient
      .from("oroeco_products")
      .update({
        attributes: nextAttributes,
        stock_quantity: nextTotal,
        in_stock: nextTotal > 0,
        updated_at: new Date().toISOString(),
      })
      .eq("id", prodRow.id);

    if (updateErr) {
      console.error("Error updating variant stock for product:", prodRow.id, updateErr);
      throw updateErr;
    }
  }
}

/**
 * Atomic POS Sale recording & inventory depletion via stored procedure.
 */
export async function recordPosSaleDb(payload: {
  saleNumber: string;
  saleType: "scontrino_rt" | "fattura_sdi" | "ricevuta_fiscale" | "reso";
  operator: string;
  paymentMethod: "cash" | "card" | "split" | "online";
  subtotal: number;
  discountMode: string;
  discountValue: number;
  discountAmount: number;
  taxableBase: number;
  vatAmount: number;
  totalAmount: number;
  cashTendered: number;
  cashChange: number;
  items: Array<{
    barcode?: string;
    sku: string;
    name: string;
    brand: string;
    price: number;
    quantity: number;
    variantId?: string;
    variantLabel?: string;
  }>;
  customerId?: string;
  lotteryCode?: string;
  rtReceiptNumber?: string;
  sdiIdentifier?: string;
}) {
  const serviceClient = getServiceSupabase();
  const { data, error } = await serviceClient.rpc("oroeco_record_pos_sale", {
    p_sale_number: payload.saleNumber,
    p_sale_type: payload.saleType,
    p_operator: payload.operator,
    p_payment_method: payload.paymentMethod,
    p_subtotal: payload.subtotal,
    p_discount_mode: payload.discountMode,
    p_discount_value: payload.discountValue,
    p_discount_amount: payload.discountAmount,
    p_taxable_base: payload.taxableBase,
    p_vat_amount: payload.vatAmount,
    p_total_amount: payload.totalAmount,
    p_cash_tendered: payload.cashTendered,
    p_cash_change: payload.cashChange,
    p_items: payload.items,
    p_customer_id: payload.customerId || null,
    p_lottery_code: payload.lotteryCode || null,
    p_rt_receipt_number: payload.rtReceiptNumber || null,
    p_sdi_identifier: payload.sdiIdentifier || null,
  });

  if (error) {
    console.error("Error executing oroeco_record_pos_sale:", error);
    throw error;
  }

  await depleteProductVariantsDb(payload.items);

  return data;
}

/**
 * Aggiorna lo stato di approvazione di un prodotto (approved, rejected, pending_approval).
 */
export async function updateProductApproval(
  id: string,
  status: "approved" | "rejected" | "pending_approval"
) {
  const serviceClient = getServiceSupabase();
  const { data, error } = await serviceClient
    .from("oroeco_products")
    .update({ approval_status: status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .maybeSingle();

  if (error) {
    console.error("Error updating product approval:", error);
    throw error;
  }
  if (!data) {
    throw new Error(
      "Aggiornamento stato prodotto non applicato su Supabase (0 righe aggiornate: verificare SUPABASE_SERVICE_ROLE_KEY/RLS)."
    );
  }
  return data;
}

/**
 * Aggiornamento massivo dello stato approvazione/visibilità di più prodotti.
 */
export async function batchUpdateProductApproval(
  ids: string[],
  status: "approved" | "rejected" | "pending_approval"
) {
  const serviceClient = getServiceSupabase();
  const { data, error } = await serviceClient
    .from("oroeco_products")
    .update({
      approval_status: status,
      updated_at: new Date().toISOString(),
    })
    .in("id", ids)
    .select();

  if (error) {
    console.error("Error batch updating product approval:", error);
    throw error;
  }
  if (!data || data.length === 0) {
    throw new Error(
      "Aggiornamento massivo non applicato su Supabase (0 righe aggiornate: verificare SUPABASE_SERVICE_ROLE_KEY/RLS)."
    );
  }
  return data;
}

/**
 * Approvazione massiva di più prodotti in un'unica transazione.
 */
export async function batchApproveProducts(ids: string[]) {
  return batchUpdateProductApproval(ids, "approved");
}

/**
 * Aggiornamento rapido dettagli prodotto (prezzo, categoria, giacenza).
 */
export async function updateProductDetails(
  id: string,
  updates: {
    name?: string;
    description?: string;
    shortDescription?: string;
    price?: number;
    compareAtPrice?: number;
    category?: ProductCategory;
    subcategory?: string;
    subcategoryLabel?: string;
    stockQuantity?: number;
    approvalStatus?: "approved" | "rejected" | "pending_approval";
    markupMultiplier?: number;
    supplierCost?: number;
    barcode?: string;
    sku?: string;
    attributes?: Record<string, any>;
    tags?: string[];
    images?: string[];
  },
  operator = "Renato",
) {
  const serviceClient = getServiceSupabase();
  let prevRow: {
    sku: string | null;
    barcode: string | null;
    name: string | null;
    stock_quantity: number | null;
    category: string | null;
    subcategory: string | null;
    subcategory_label: string | null;
    attributes: Record<string, any> | null;
    tags: string[] | null;
  } | null = null;

  if (
    updates.stockQuantity !== undefined ||
    updates.attributes !== undefined ||
    updates.category !== undefined ||
    updates.subcategory !== undefined ||
    updates.subcategoryLabel !== undefined ||
    updates.tags !== undefined
  ) {
    const { data: current } = await serviceClient
      .from("oroeco_products")
      .select(
        "sku, barcode, name, stock_quantity, category, subcategory, subcategory_label, attributes, tags",
      )
      .eq("id", id)
      .maybeSingle();
    if (current) prevRow = current;
  }

  const payload: any = { updated_at: new Date().toISOString() };
  if (updates.name !== undefined) payload.name = updates.name;
  if (updates.description !== undefined) payload.description = updates.description;
  if (updates.shortDescription !== undefined) payload.short_description = updates.shortDescription;
  if (updates.price !== undefined) payload.price = updates.price;
  if (updates.compareAtPrice !== undefined)
    payload.compare_at_price = updates.compareAtPrice;
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.stockQuantity !== undefined) {
    const normalizedQty = Math.max(0, Math.floor(Number(updates.stockQuantity) || 0));
    payload.stock_quantity = normalizedQty;
    payload.in_stock = normalizedQty > 0;
  }
  if (updates.approvalStatus !== undefined)
    payload.approval_status = updates.approvalStatus;
  if (updates.markupMultiplier !== undefined)
    payload.markup_multiplier = updates.markupMultiplier;
  if (updates.supplierCost !== undefined)
    payload.supplier_cost = updates.supplierCost;
  if (updates.barcode !== undefined) payload.barcode = updates.barcode;
  if (updates.sku !== undefined) payload.sku = updates.sku;
  if (updates.attributes !== undefined) {
    const normalized = normalizeAttributesWithVariants(updates.attributes);
    payload.attributes = normalized.attributes;
    // Invariante: se il prodotto ha varianti, la giacenza totale coincide sempre con la somma delle varianti
    if (normalized.totalStock !== null) {
      payload.stock_quantity = normalized.totalStock;
      payload.in_stock = normalized.totalStock > 0;
    }
  }
  if (updates.tags !== undefined) {
    payload.tags = updates.tags;
  }

  if (
    updates.category !== undefined ||
    updates.subcategory !== undefined ||
    updates.subcategoryLabel !== undefined
  ) {
    const effectiveCategory = (updates.category ??
      prevRow?.category ??
      "gioielli") as ProductCategory;
    const resolved = resolveCanonicalSubcategory(
      effectiveCategory,
      updates.subcategory ?? updates.subcategoryLabel ?? prevRow?.subcategory,
      prevRow?.subcategory,
    );
    payload.subcategory = resolved.subcategory;
    payload.subcategory_label = resolved.subcategoryLabel;

    if (
      effectiveCategory === "orologi" &&
      (resolved.subcategory === "uomo" || resolved.subcategory === "donna")
    ) {
      const baseAttributes = payload.attributes ?? prevRow?.attributes ?? {};
      const baseTags = payload.tags ?? prevRow?.tags ?? [];
      const synced = syncWatchGenderMetadata(
        effectiveCategory,
        resolved.subcategory,
        baseAttributes,
        baseTags,
      );
      payload.attributes = synced.attributes;
      payload.tags = synced.tags;
    }
  }

  if (updates.images !== undefined) payload.images = sanitizeProductImages(updates.images);

  const { data, error } = await serviceClient
    .from("oroeco_products")
    .update(payload)
    .eq("id", id)
    .select()
    .maybeSingle();

  if (error) {
    console.error("Error updating product details:", error);
    throw error;
  }
  if (!data) {
    throw new Error(
      "Salvataggio dettagli prodotto non applicato su Supabase (0 righe aggiornate: verificare SUPABASE_SERVICE_ROLE_KEY/RLS)."
    );
  }

  if (
    prevRow &&
    typeof payload.stock_quantity === "number" &&
    payload.stock_quantity !== Number(prevRow.stock_quantity || 0)
  ) {
    const prevQty = Number(prevRow.stock_quantity || 0);
    const nextQty = payload.stock_quantity;
    try {
      await serviceClient.from("oroeco_inventory_transactions").insert({
        product_id: id,
        sku: data.sku || prevRow.sku || "",
        barcode: data.barcode || prevRow.barcode || "",
        product_name: data.name || prevRow.name || "",
        change_quantity: nextQty - prevQty,
        previous_quantity: prevQty,
        new_quantity: nextQty,
        movement_type: "manual_adjustment",
        reference_id: `ADMIN-STOCK-${Date.now()}`,
        operator: operator || "Renato",
        notes: "Rettifica giacenza da Gestionale Admin",
      });
    } catch (logErr) {
      console.error("Failed to record admin stock adjustment log:", logErr);
    }
  }

  return data;
}
