import { getServiceSupabase } from "@/lib/supabase";
import {
  depleteVariantStock,
  normalizeAttributesWithVariants,
  sumVariantStock,
} from "@/lib/variants";
import type { Product, Brand } from "@/types/product";
import type { InventoryMovementType, InventoryTransaction } from "@/types/cassa";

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

/**
 * Fetch recent inventory audit transactions from Supabase.
 */
export async function getDbInventoryTransactions(
  limit = 500,
): Promise<InventoryTransaction[]> {
  const serviceClient = getServiceSupabase();
  const { data, error } = await serviceClient
    .from("oroeco_inventory_transactions")
    .select("*")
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
 * Fetch ONLY approved public products using explicit non-sensitive column projection.
 */
export async function getPublicDbProducts(): Promise<Product[]> {
  const serviceClient = getServiceSupabase();
  const PAGE_SIZE = 1000;
  const allRows: any[] = [];

  for (let offset = 0; offset < 10000; offset += PAGE_SIZE) {
    const { data, error } = await serviceClient
      .from("oroeco_products")
      .select(PUBLIC_PRODUCT_COLUMNS)
      .eq("approval_status", "approved")
      .order("created_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error("Error fetching public products from Supabase:", error);
      if (allRows.length === 0) return [];
      break;
    }

    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  return allRows.map((p) => mapDbRowToProduct(p, false));
}

/**
 * Fetch all products (including Solo Cassa and supplier costs) — RESERVED FOR AUTHENTICATED ADMIN API ONLY.
 */
export async function getDbProducts(): Promise<Product[]> {
  const serviceClient = getServiceSupabase();
  const PAGE_SIZE = 1000;
  const allRows: any[] = [];

  for (let offset = 0; offset < 10000; offset += PAGE_SIZE) {
    const { data, error } = await serviceClient
      .from("oroeco_products")
      .select("*")
      .order("created_at", { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error("Error fetching products from Supabase:", error);
      if (allRows.length === 0) return [];
      break;
    }

    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  return allRows.map((p) => mapDbRowToProduct(p, true));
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
    category?: any;
    subcategory?: string;
    subcategoryLabel?: string;
    stockQuantity?: number;
    approvalStatus?: "approved" | "rejected" | "pending_approval";
    markupMultiplier?: number;
    supplierCost?: number;
    barcode?: string;
    sku?: string;
    attributes?: Record<string, any>;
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
  } | null = null;

  if (updates.stockQuantity !== undefined || updates.attributes !== undefined) {
    const { data: current } = await serviceClient
      .from("oroeco_products")
      .select("sku, barcode, name, stock_quantity")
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
  if (updates.subcategory !== undefined)
    payload.subcategory = updates.subcategory;
  if (updates.subcategoryLabel !== undefined)
    payload.subcategory_label = updates.subcategoryLabel;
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
  if (updates.images !== undefined) payload.images = updates.images;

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
