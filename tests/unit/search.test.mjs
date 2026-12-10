import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesCodeExact,
  matchesCodeSubstring,
  matchesProductSearch,
  normalizeCode,
} from "../../lib/search.ts";

function makeProduct(overrides = {}) {
  return {
    id: "prod-vb-1",
    slug: "villeroy-boch-statement-10-1621-9674",
    name: "Villeroy & Boch — Piatto Statement Bianco 27 cm",
    brand: "Villeroy & Boch",
    brandSlug: "villeroy-boch",
    category: "casa",
    subcategory: "porcellana",
    subcategoryLabel: "Porcellana",
    price: 18.5,
    currency: "EUR",
    images: ["https://example.com/piatto.jpg"],
    description: "Piatto piano in porcellana",
    inStock: true,
    stockQuantity: 6,
    barcode: "4003686357426",
    sku: "10-1621-9674",
    attributes: {},
    tags: ["porcellana", "tavola"],
    createdAt: "2026-12-09T00:00:00Z",
    ...overrides,
  };
}

test("normalizeCode rimuove trattini, spazi, punti, slash, underscore e trattini lunghi", () => {
  assert.equal(normalizeCode("10-1621-9674"), "1016219674");
  assert.equal(normalizeCode("10 1621 9674"), "1016219674");
  assert.equal(normalizeCode("10.1621/9674_A—B–C"), "1016219674abc");
  assert.equal(normalizeCode("  VB-9674  "), "vb9674");
  assert.equal(normalizeCode("---"), "");
  assert.equal(normalizeCode(null), "");
  assert.equal(normalizeCode(undefined), "");
});

test("matchesCodeExact e matchesCodeSubstring gestiscono separatori bidirezionali e prevengono falsi positivi", () => {
  assert.equal(matchesCodeExact("10-1621-9674", "1016219674"), true);
  assert.equal(matchesCodeExact("1016219674", "10-1621-9674"), true);
  assert.equal(matchesCodeExact("VB-9674", "vb 9674"), true);
  assert.equal(matchesCodeExact("10-1621-9674", "16219674"), false);
  assert.equal(matchesCodeExact("10-1621-9674", "---"), false);

  assert.equal(matchesCodeSubstring("10-1621-9674.jpg", "1016219674"), true);
  assert.equal(matchesCodeSubstring("1016219674.jpg", "10-1621-9674"), true);
  assert.equal(matchesCodeSubstring("10-1621-9674", "16219674"), true);
  assert.equal(matchesCodeSubstring("10-1621-9674", "---"), false);
  assert.equal(matchesCodeSubstring("", "101621"), false);
});

test("matchesProductSearch trova codici Villeroy con o senza trattini e parziali", () => {
  const villeroy = makeProduct();

  for (const query of [
    "1016219674",
    "10-1621-9674",
    "10 1621 9674",
    "10.1621.9674",
    "16219674",
    "101621",
    "villeroy 1016219674",
  ]) {
    assert.equal(
      matchesProductSearch(villeroy, query),
      true,
      `Atteso match per query: ${query}`,
    );
  }

  // Direzione inversa: codice senza trattini in DB, query con trattini
  const plainCodeProduct = makeProduct({ sku: "1016219674" });
  assert.equal(matchesProductSearch(plainCodeProduct, "10-1621-9674"), true);
});

test("matchesProductSearch gestisce alfanumerici, varianti, codici nel nome, prezzi e anti-falsi-positivi", () => {
  const vbShort = makeProduct({ sku: "VB-9674", name: "Tazza VB" });
  assert.equal(matchesProductSearch(vbShort, "vb9674"), true);

  const orcProd = makeProduct({ sku: "ORC-AN-001", name: "Solitario" });
  assert.equal(matchesProductSearch(orcProd, "orcan001"), true);

  const variantProd = makeProduct({ sku: "BASE-1" });
  assert.equal(
    matchesProductSearch(variantProd, "1016219674a", {
      variantCodes: ["10-1621-9674-A"],
    }),
    true,
  );

  const codeInNameProd = makeProduct({
    sku: "INTERNAL-99",
    name: "Piatto Statement 10-1621-9674",
  });
  assert.equal(matchesProductSearch(codeInNameProd, "1016219674"), true);

  // Anti-falsi-positivi (inclusi separatori singoli o multipli contro nomi/prezzi con trattini/punti/virgole)
  const villeroy = makeProduct({
    name: "Villeroy & Boch — Piatto --- Statement 27 cm",
  });
  assert.equal(matchesProductSearch(villeroy, "---"), false);
  assert.equal(matchesProductSearch(villeroy, "-"), false);
  assert.equal(matchesProductSearch(villeroy, "—"), false);
  assert.equal(
    matchesProductSearch(villeroy, ".", { extraText: ["18.50", "18,50"] }),
    false,
  );
  assert.equal(
    matchesProductSearch(villeroy, ",", { extraText: ["18.50", "18,50"] }),
    false,
  );
  assert.equal(matchesCodeSubstring("folder/10-1621---9674.jpg", "---"), false);
  assert.equal(matchesCodeSubstring("folder/10-1621-9674.jpg", "/"), false);
  assert.equal(matchesCodeSubstring("folder/10-1621-9674.jpg", "."), false);
  assert.equal(matchesProductSearch(villeroy, "10 9999 0000"), false);
  assert.equal(matchesProductSearch(villeroy, "villeroy 999999"), false);

  // Prezzi in extraText
  assert.equal(
    matchesProductSearch(villeroy, "18,50", {
      extraText: ["18.50", "18,50"],
    }),
    true,
  );
  const expensive = makeProduct({ price: 1290 });
  assert.equal(
    matchesProductSearch(expensive, "1290", {
      extraText: ["1290.00", "1290,00", "1290"],
    }),
    true,
  );
});
