import assert from "node:assert/strict";
import test from "node:test";
import {
  depleteVariantStock,
  findProductAndVariantByCode,
  getCartItemKey,
  getDefaultSelectedVariant,
  getLineDisplayName,
  getProductVariants,
  hasProductVariants,
  normalizeAttributesWithVariants,
  sumVariantStock,
} from "../../lib/variants.ts";

function makeProduct(overrides = {}) {
  return {
    id: "prod-1",
    slug: "test-prod",
    name: "Cuorematto — Candela Profumata in Latta Ø 6 cm",
    brand: "Cuorematto",
    brandSlug: "cuorematto",
    category: "natale",
    subcategory: "decorazioni",
    subcategoryLabel: "Decorazioni",
    price: 3.5,
    currency: "EUR",
    images: ["https://example.com/main.webp"],
    description: "Test",
    inStock: true,
    stockQuantity: 5,
    barcode: "8054616267465",
    sku: "A4140",
    attributes: {},
    tags: [],
    createdAt: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

test("getProductVariants normalizza id, stock intero >= 0 e gestisce assenza varianti", () => {
  assert.deepEqual(getProductVariants({ attributes: {} }), []);
  assert.equal(hasProductVariants({ attributes: {} }), false);

  const prod = makeProduct({
    attributes: {
      variants: [
        { id: "pupazzo-verde", label: "Pupazzo Verde", image: " https://img/1.webp ", stock: 2.9 },
        { id: "", label: "Babbo Rosso", image: "https://img/2.webp", stock: -4 },
        { id: "pupazzo-verde", label: "Duplicato", image: "https://img/3.webp", stock: 1 },
      ],
    },
  });

  const variants = getProductVariants(prod);
  assert.equal(variants.length, 3);
  assert.equal(variants[0].stock, 2);
  assert.equal(variants[0].image, "https://img/1.webp");
  assert.equal(variants[1].id, "babbo-rosso");
  assert.equal(variants[1].stock, 0);
  assert.notEqual(variants[2].id, variants[0].id);
  assert.equal(sumVariantStock(variants), 3);
  assert.equal(hasProductVariants(prod), true);
});

test("normalizeAttributesWithVariants mantiene stock_quantity allineato alla somma", () => {
  const without = normalizeAttributesWithVariants({ material: "Ceramica" });
  assert.equal(without.totalStock, null);
  assert.equal(without.variants.length, 0);

  const withVars = normalizeAttributesWithVariants({
    material: "Latta",
    variants: [
      { id: "v1", label: "Verde", image: "https://img/1.webp", stock: 2 },
      { id: "v2", label: "Rossa", image: "https://img/2.webp", stock: 3 },
    ],
  });
  assert.equal(withVars.totalStock, 5);
  assert.equal(withVars.attributes.variants.length, 2);
});

test("getDefaultSelectedVariant sceglie la prima variante disponibile o la prima se tutte esaurite", () => {
  const prodPartial = makeProduct({
    attributes: {
      variants: [
        { id: "v1", label: "Esaurita", image: "1", stock: 0 },
        { id: "v2", label: "Disponibile", image: "2", stock: 2 },
      ],
    },
  });
  assert.equal(getDefaultSelectedVariant(prodPartial)?.id, "v2");

  const prodAllZero = makeProduct({
    attributes: {
      variants: [
        { id: "v1", label: "Prima", image: "1", stock: 0 },
        { id: "v2", label: "Seconda", image: "2", stock: 0 },
      ],
    },
  });
  assert.equal(getDefaultSelectedVariant(prodAllZero)?.id, "v1");
});

test("depleteVariantStock scala la variante corretta, fa clamp a 0 e gestisce multi-variante in sequenza", () => {
  const initial = [
    { id: "v1", label: "Verde", image: "1", stock: 2 },
    { id: "v2", label: "Rossa", image: "2", stock: 1 },
    { id: "v3", label: "Azzurra", image: "3", stock: 1 },
  ];

  // Vendita 1x v1 e 1x v2 nello stesso ordine
  const step1 = depleteVariantStock(initial, "v1", 1);
  assert.equal(step1.totalStock, 3);
  assert.equal(step1.variants[0].stock, 1);

  const step2 = depleteVariantStock(step1.variants, "v2", 1);
  assert.equal(step2.totalStock, 2);
  assert.equal(step2.variants[1].stock, 0);

  // Vendita oltre giacenza fa clamp a 0
  const step3 = depleteVariantStock(step2.variants, "v1", 5);
  assert.equal(step3.variants[0].stock, 0);
  assert.equal(step3.totalStock, 1);

  // Fallback difensivo senza variantId scala dall'ultima disponibile
  const step4 = depleteVariantStock(step3.variants, undefined, 1);
  assert.equal(step4.variants[2].stock, 0);
  assert.equal(step4.totalStock, 0);
});

test("findProductAndVariantByCode gestisce prodotti singoli, barcode condivisi e barcode per variante", () => {
  const singleProd = makeProduct({
    id: "single",
    sku: "S100",
    barcode: "8000000000011",
    attributes: {},
  });

  const sharedBarcodeProd = makeProduct({
    id: "shared",
    sku: "A4140",
    barcode: "8054616267465",
    attributes: {
      variants: [
        { id: "pupazzo-verde", label: "Pupazzo Verde", image: "1", stock: 2 },
        { id: "babbo-rosso", label: "Babbo Rosso", image: "2", stock: 1, barcode: "8054616267465-R" },
      ],
    },
  });

  const singleVariantProd = makeProduct({
    id: "onevar",
    sku: "A9999",
    barcode: "CM-A9999",
    attributes: {
      variants: [{ id: "unico", label: "Unico", image: "1", stock: 1 }],
    },
  });

  const catalog = [singleProd, sharedBarcodeProd, singleVariantProd];

  // 1. Prodotto senza varianti -> match diretto
  const m1 = findProductAndVariantByCode(catalog, "8000000000011");
  assert.equal(m1?.product.id, "single");
  assert.equal(m1?.needsVariantSelection, false);
  assert.equal(m1?.variant, undefined);

  // 2. Barcode condiviso -> apre modale scelta veloce
  const m2 = findProductAndVariantByCode(catalog, "8054616267465");
  assert.equal(m2?.product.id, "shared");
  assert.equal(m2?.needsVariantSelection, true);

  // 2b. Match su SKU condiviso (case-insensitive) -> apre modale scelta veloce
  const m2b = findProductAndVariantByCode(catalog, " a4140 ");
  assert.equal(m2b?.product.id, "shared");
  assert.equal(m2b?.needsVariantSelection, true);

  // 3. Barcode dedicato su singola variante -> 0 click
  const m3 = findProductAndVariantByCode(catalog, "8054616267465-r");
  assert.equal(m3?.product.id, "shared");
  assert.equal(m3?.needsVariantSelection, false);
  assert.equal(m3?.variant?.id, "babbo-rosso");

  // 4. Prodotto con 1 sola variante -> seleziona direttamente quella variante
  const m4 = findProductAndVariantByCode(catalog, "CM-A9999");
  assert.equal(m4?.product.id, "onevar");
  assert.equal(m4?.needsVariantSelection, false);
  assert.equal(m4?.variant?.id, "unico");

  // 5. Barcode inesistente -> null
  assert.equal(findProductAndVariantByCode(catalog, "0000000"), null);
});

test("findProductAndVariantByCode supporta codici SKU e barcode variante senza trattini mantenendo priorità esatta", () => {
  const villeroyParent = makeProduct({
    id: "villeroy-parent",
    sku: "10-1621-9674",
    barcode: "4003686357426",
    attributes: {},
  });

  const variantDashed = makeProduct({
    id: "villeroy-variants",
    sku: "10-1621-0000",
    barcode: "4003686000000",
    attributes: {
      variants: [
        { id: "bianco", label: "Bianco", image: "1", stock: 2, barcode: "10-1621-8405-A" },
        { id: "nero", label: "Nero", image: "2", stock: 1, barcode: "10-1621-8405-B" },
      ],
    },
  });

  const exactConflictA = makeProduct({
    id: "exact-a",
    sku: "1016219674",
    barcode: "9999999999991",
    attributes: {},
  });

  const catalog = [villeroyParent, variantDashed];

  // Lookup padre senza trattini e con spazi
  assert.equal(findProductAndVariantByCode(catalog, "1016219674")?.product.id, "villeroy-parent");
  assert.equal(findProductAndVariantByCode(catalog, "10 1621 9674")?.product.id, "villeroy-parent");

  // Lookup barcode variante senza trattini -> 0-click sulla variante corretta
  const varMatch = findProductAndVariantByCode(catalog, "1016218405b");
  assert.equal(varMatch?.product.id, "villeroy-variants");
  assert.equal(varMatch?.needsVariantSelection, false);
  assert.equal(varMatch?.variant?.id, "nero");

  // Priorità match esatto su match normalizzato
  const prioritized = findProductAndVariantByCode([villeroyParent, exactConflictA], "1016219674");
  assert.equal(prioritized?.product.id, "exact-a");

  // Query di soli separatori -> null
  assert.equal(findProductAndVariantByCode(catalog, "---"), null);
});

test("getCartItemKey e getLineDisplayName distinguono due varianti dello stesso prodotto", () => {
  const k1 = getCartItemKey("prod-a4140", "pupazzo-verde");
  const k2 = getCartItemKey("prod-a4140", "babbo-rosso");
  const kLegacy = getCartItemKey("prod-a4140");
  assert.notEqual(k1, k2);
  assert.notEqual(k1, kLegacy);
  assert.equal(kLegacy, "prod-a4140");
  assert.equal(getLineDisplayName("Candela", "Latta Verde"), "Candela — Latta Verde");
  assert.equal(getLineDisplayName("Candela"), "Candela");
});
