import type { ProductCategory } from "@/types/product";

export interface SubcategoryOption {
  slug: string;
  label: string;
}

/**
 * Sottocategorie ufficiali canoniche per macro-categoria.
 * Fonte unica condivisa tra navigazione storefront, modale admin e backend DB.
 */
export const OFFICIAL_SUBCATEGORIES_BY_CATEGORY: Record<
  ProductCategory,
  SubcategoryOption[]
> = {
  gioielli: [
    { slug: "anelli", label: "Anelli" },
    { slug: "bracciali", label: "Bracciali" },
    { slug: "collane", label: "Collane" },
    { slug: "orecchini", label: "Orecchini" },
    { slug: "ciondoli", label: "Ciondoli e Componenti" },
  ],
  orologi: [
    { slug: "uomo", label: "Orologi Uomo" },
    { slug: "donna", label: "Orologi Donna" },
  ],
  accessori: [
    { slug: "pelletteria", label: "Pelletteria" },
    { slug: "portachiavi", label: "Portachiavi" },
  ],
  casa: [
    { slug: "statue", label: "Statue" },
    { slug: "profumatori", label: "Profumatori" },
    { slug: "candele", label: "Candele" },
    { slug: "vasi", label: "Vasi" },
    { slug: "decanter", label: "Decanter" },
  ],
  natale: [
    { slug: "decorazioni", label: "Decorazioni" },
    { slug: "regali", label: "Regali di Natale" },
  ],
};

const SUBCATEGORY_ALIASES: Record<ProductCategory, Record<string, string>> = {
  gioielli: {
    anelli: "anelli",
    anello: "anelli",
    bracciali: "bracciali",
    bracciale: "bracciali",
    collane: "collane",
    collana: "collane",
    collier: "collane",
    orecchini: "orecchini",
    orecchino: "orecchini",
    ciondoli: "ciondoli",
    ciondolo: "ciondoli",
    "ciondoli-e-componenti": "ciondoli",
    charm: "ciondoli",
    charms: "ciondoli",
  },
  orologi: {
    uomo: "uomo",
    "orologi-uomo": "uomo",
    "orologio-uomo": "uomo",
    maschile: "uomo",
    donna: "donna",
    "orologi-donna": "donna",
    "orologio-donna": "donna",
    femminile: "donna",
  },
  accessori: {
    pelletteria: "pelletteria",
    portachiavi: "portachiavi",
  },
  casa: {
    statue: "statue",
    "complementi-e-sculture": "statue",
    profumatori: "profumatori",
    "profumatori-d-ambiente": "profumatori",
    candele: "candele",
    vasi: "vasi",
    decanter: "decanter",
  },
  natale: {
    decorazioni: "decorazioni",
    regali: "regali",
    "regali-di-natale": "regali",
  },
};

function slugifySubcategory(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getSubcategoryOptions(
  category: ProductCategory,
): SubcategoryOption[] {
  return OFFICIAL_SUBCATEGORIES_BY_CATEGORY[category] ?? [];
}

/**
 * Risolve uno slug o label di sottocategoria nello slug/label canonico ufficiale
 * per la macro-categoria indicata (es. "Orologi Uomo" / "orologi-uomo" -> { subcategory: "uomo", subcategoryLabel: "Orologi Uomo" }).
 * Preserva eventuali sottocategorie legacy non ufficiali (es. "solidali") se passate esplicitamente.
 */
export function resolveCanonicalSubcategory(
  category: ProductCategory,
  rawSlugOrLabel?: string | null,
  fallbackSlug?: string | null,
): { subcategory: string; subcategoryLabel: string } {
  const options = getSubcategoryOptions(category);
  const aliases = SUBCATEGORY_ALIASES[category] ?? {};

  const candidates = [rawSlugOrLabel, fallbackSlug]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    const normalized = slugifySubcategory(candidate);
    if (!normalized) continue;

    const directMatch = options.find(
      (opt) =>
        opt.slug === normalized ||
        slugifySubcategory(opt.label) === normalized,
    );
    if (directMatch) {
      return {
        subcategory: directMatch.slug,
        subcategoryLabel: directMatch.label,
      };
    }

    const aliasedSlug = aliases[normalized];
    if (aliasedSlug) {
      const aliasedMatch = options.find((opt) => opt.slug === aliasedSlug);
      if (aliasedMatch) {
        return {
          subcategory: aliasedMatch.slug,
          subcategoryLabel: aliasedMatch.label,
        };
      }
    }
  }

  const rawTrimmed = String(rawSlugOrLabel ?? "").trim();
  const fallbackTrimmed = String(fallbackSlug ?? "").trim();
  if (rawTrimmed) {
    const legacySlug =
      fallbackTrimmed && slugifySubcategory(fallbackTrimmed) === slugifySubcategory(rawTrimmed)
        ? fallbackTrimmed
        : slugifySubcategory(rawTrimmed);
    if (legacySlug) {
      return {
        subcategory: legacySlug,
        subcategoryLabel: rawTrimmed,
      };
    }
  }

  if (fallbackTrimmed) {
    const legacySlug = slugifySubcategory(fallbackTrimmed);
    if (legacySlug) {
      return {
        subcategory: legacySlug,
        subcategoryLabel: fallbackTrimmed,
      };
    }
  }

  const first = options[0];
  return first
    ? { subcategory: first.slug, subcategoryLabel: first.label }
    : { subcategory: "", subcategoryLabel: "" };
}

/**
 * Mantiene coerenti attributes.Genere (ed eventuale attributes.gender) e i tag "uomo"/"donna"
 * quando un orologio viene assegnato o spostato tra "Orologi Uomo" e "Orologi Donna".
 */
export function syncWatchGenderMetadata(
  category: ProductCategory,
  subcategory: string,
  attributes?: Record<string, any> | null,
  tags?: string[] | null,
): { attributes: Record<string, any>; tags: string[] } {
  const nextAttributes: Record<string, any> =
    attributes && typeof attributes === "object" ? { ...attributes } : {};
  const nextTags: string[] = Array.isArray(tags)
    ? tags.map((t) => String(t).trim()).filter(Boolean)
    : [];

  if (category !== "orologi" || (subcategory !== "uomo" && subcategory !== "donna")) {
    return { attributes: nextAttributes, tags: nextTags };
  }

  const targetGender = subcategory === "uomo" ? "Uomo" : "Donna";
  const targetTag = subcategory;
  const oppositeTag = subcategory === "uomo" ? "donna" : "uomo";

  nextAttributes.Genere = targetGender;
  if ("gender" in nextAttributes) {
    nextAttributes.gender = targetGender;
  }

  const filteredTags: string[] = [];
  const seen = new Set<string>();
  for (const tag of nextTags) {
    const low = tag.toLowerCase();
    if (low === oppositeTag || seen.has(low)) continue;
    seen.add(low);
    filteredTags.push(tag);
  }
  if (!seen.has(targetTag)) {
    filteredTags.push(targetTag);
  }

  return { attributes: nextAttributes, tags: filteredTags };
}
