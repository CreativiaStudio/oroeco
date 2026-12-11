import assert from "node:assert/strict";
import test from "node:test";
import {
  getSubcategoryOptions,
  OFFICIAL_SUBCATEGORIES_BY_CATEGORY,
  resolveCanonicalSubcategory,
  syncWatchGenderMetadata,
} from "../../lib/subcategories.ts";

test("resolveCanonicalSubcategory normalizza sottocategorie e alias ufficiali", () => {
  assert.deepEqual(resolveCanonicalSubcategory("orologi", "Orologi Uomo"), {
    subcategory: "uomo",
    subcategoryLabel: "Orologi Uomo",
  });
  assert.deepEqual(
    resolveCanonicalSubcategory("orologi", "orologi-uomo", "orologi-uomo"),
    {
      subcategory: "uomo",
      subcategoryLabel: "Orologi Uomo",
    },
  );
  assert.deepEqual(resolveCanonicalSubcategory("orologi", "Orologi Donna"), {
    subcategory: "donna",
    subcategoryLabel: "Orologi Donna",
  });
  assert.deepEqual(resolveCanonicalSubcategory("orologi", "donna"), {
    subcategory: "donna",
    subcategoryLabel: "Orologi Donna",
  });

  // Verifica tutte le categorie ufficiali
  for (const [category, options] of Object.entries(
    OFFICIAL_SUBCATEGORIES_BY_CATEGORY,
  )) {
    for (const opt of options) {
      assert.deepEqual(resolveCanonicalSubcategory(category, opt.slug), {
        subcategory: opt.slug,
        subcategoryLabel: opt.label,
      });
      assert.deepEqual(resolveCanonicalSubcategory(category, opt.label), {
        subcategory: opt.slug,
        subcategoryLabel: opt.label,
      });
    }
  }

  // Fallback legacy preservato (es. casa/solidali)
  assert.deepEqual(resolveCanonicalSubcategory("casa", "Solidali", "solidali"), {
    subcategory: "solidali",
    subcategoryLabel: "Solidali",
  });

  // Fallback vuoto alla prima opzione ufficiale
  assert.deepEqual(resolveCanonicalSubcategory("orologi", ""), {
    subcategory: "uomo",
    subcategoryLabel: "Orologi Uomo",
  });
  assert.equal(getSubcategoryOptions("orologi").length, 2);
});

test("syncWatchGenderMetadata sincronizza Genere e tag sugli orologi senza alterare altre categorie", () => {
  // Donna -> Uomo
  const toMan = syncWatchGenderMetadata(
    "orologi",
    "uomo",
    {
      Genere: "Donna",
      Collezione: "Montreux",
      Referenza: "SR.4445M/01",
    },
    ["stroili", "orologi", "donna", "montreux"],
  );
  assert.equal(toMan.attributes.Genere, "Uomo");
  assert.equal(toMan.attributes.Collezione, "Montreux");
  assert.deepEqual(toMan.tags, ["stroili", "orologi", "montreux", "uomo"]);

  // Uomo -> Donna (con eventuale chiave gender e tag duplicati)
  const toWoman = syncWatchGenderMetadata(
    "orologi",
    "donna",
    { Genere: "Uomo", gender: "Uomo" },
    ["stroili", "orologi", "uomo", "Uomo"],
  );
  assert.equal(toWoman.attributes.Genere, "Donna");
  assert.equal(toWoman.attributes.gender, "Donna");
  assert.deepEqual(toWoman.tags, ["stroili", "orologi", "donna"]);

  // Altre categorie invariate
  const jewelry = syncWatchGenderMetadata(
    "gioielli",
    "anelli",
    { Genere: "Donna", metal: "Oro 18 kt" },
    ["stroili", "anelli", "donna"],
  );
  assert.deepEqual(jewelry.attributes, { Genere: "Donna", metal: "Oro 18 kt" });
  assert.deepEqual(jewelry.tags, ["stroili", "anelli", "donna"]);
});
