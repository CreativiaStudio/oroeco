"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Filter, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { ProductCard } from "@/components/product/ProductCard";
import { rankProductSearchMatches } from "@/lib/search";
import { cn } from "@/lib/utils";
import { getProductVariants } from "@/lib/variants";
import type { Product } from "@/types/product";

export interface ExplorerFilter {
  value: string;
  label: string;
}

type SortKey = "rilevanza" | "prezzo-asc" | "prezzo-desc" | "novita";

const sortOptions: { value: SortKey; label: string }[] = [
  { value: "rilevanza", label: "Rilevanza" },
  { value: "novita", label: "Novità" },
  { value: "prezzo-asc", label: "Prezzo: crescente" },
  { value: "prezzo-desc", label: "Prezzo: decrescente" },
];

interface CategoryExplorerProps {
  products: Product[];
  filters: ExplorerFilter[];
  /** Dimensione su cui applicare i filtri. */
  filterType?: "subcategory" | "brand" | "category";
  filterLabel?: string;
  initialFilter?: string;
  initialSearchQuery?: string;
  enableBrandFacet?: boolean;
  scopeCountsToSearch?: boolean;
  syncSearchToUrl?: boolean;
}

const MOVEMENT_OPTIONS = [
  { value: "automatico", label: "Meccanico / Automatico" },
  { value: "crono", label: "Cronografo" },
  { value: "quarzo", label: "Quarzo / Precisionist 262 kHz" },
];

const STONE_OPTIONS = [
  { value: "diamante", label: "Diamanti Naturali" },
  { value: "gemme_colore", label: "Zaffiri, Rubini o Smeraldi" },
  { value: "perla", label: "Perle Coltivate" },
  { value: "topazio_zirconi", label: "Topazio, Ametista & Zirconi" },
];

const PRICE_OPTIONS = [
  { value: "under50", label: "Meno di 50 €" },
  { value: "50_150", label: "50 € – 150 €" },
  { value: "150_500", label: "150 € – 500 €" },
  { value: "over500", label: "Oltre 500 € (Alta Gamma)" },
];

function getRawMaterialText(p: Product): string {
  const attrs = p.attributes as Record<string, unknown> | undefined;
  return String(
    attrs?.caseMaterial ||
      attrs?.["Materiale cassa"] ||
      attrs?.metal ||
      attrs?.material ||
      attrs?.Materiale ||
      "",
  ).toLowerCase();
}

function matchesMaterial(p: Product, materialFilter: string): boolean {
  if (materialFilter === "all") return true;
  const rawMat = getRawMaterialText(p);
  if (materialFilter === "oro") return rawMat.includes("oro");
  if (materialFilter === "argento") return rawMat.includes("argento");
  if (materialFilter === "acciaio") return rawMat.includes("acciaio");
  if (materialFilter === "bronzo") return rawMat.includes("bronzo");
  if (materialFilter === "titanio") return rawMat.includes("titan");
  if (materialFilter === "pelle_silicone") {
    return /pelle|silicone|polimero|saffiano|cuoio/.test(rawMat);
  }
  if (materialFilter === "porcellana_cristallo") {
    return (
      rawMat.includes("porcellana") ||
      rawMat.includes("cristallo") ||
      rawMat.includes("ceramica") ||
      rawMat.includes("vetro")
    );
  }
  if (materialFilter === "legno_vetro") {
    return /legno|bamb|vetro|midollino/.test(rawMat);
  }
  return true;
}

function matchesMovement(p: Product, movementFilter: string): boolean {
  if (movementFilter === "all") return true;
  const attrs = p.attributes as Record<string, unknown> | undefined;
  const mov = String(attrs?.movement || attrs?.Movimento || "").toLowerCase();
  const name = p.name.toLowerCase();
  if (movementFilter === "automatico") {
    return mov.includes("automatic") || mov.includes("meccanic");
  }
  if (movementFilter === "crono") {
    return mov.includes("crono") || name.includes("crono");
  }
  if (movementFilter === "quarzo") {
    return mov.includes("quarz") || mov.includes("precisionist");
  }
  return true;
}

function matchesStone(p: Product, stoneFilter: string): boolean {
  if (stoneFilter === "all") return true;
  const stones = (p.attributes?.stones || []).map((s) => s.toLowerCase());
  const hasPearl =
    stones.some((s) => /perla|perle/i.test(s)) ||
    Boolean((p.attributes as Record<string, unknown>)?.pearlType);
  if (stoneFilter === "diamante") {
    return stones.some((s) => s.includes("diamant"));
  }
  if (stoneFilter === "gemme_colore") {
    return stones.some((s) => /zaffir|rubin|smerald/i.test(s));
  }
  if (stoneFilter === "perla") {
    return hasPearl;
  }
  if (stoneFilter === "topazio_zirconi") {
    return stones.some((s) => /topazio|ametista|zircon|labradorite/i.test(s));
  }
  return true;
}

function matchesGender(p: Product, genderFilter: string): boolean {
  if (genderFilter === "all") return true;
  const attrs = p.attributes as Record<string, unknown> | undefined;
  const g = String(attrs?.gender || attrs?.Genere || "").trim().toLowerCase();
  if (genderFilter === "donna") return g === "donna" || g.includes("femmin");
  if (genderFilter === "uomo") return g === "uomo" || g.includes("masch");
  if (genderFilter === "unisex") return g === "unisex";
  return g === genderFilter;
}

function matchesPrice(p: Product, priceFilter: string): boolean {
  if (priceFilter === "under50") return p.price < 50;
  if (priceFilter === "50_150") return p.price >= 50 && p.price <= 150;
  if (priceFilter === "150_500") return p.price > 150 && p.price <= 500;
  if (priceFilter === "over500") return p.price > 500;
  return true;
}

/** Griglia prodotti con filtri facet avanzati (materiale, movimento, pietre, prezzo) e ordinamento. */
export function CategoryExplorer({
  products,
  filters,
  filterType = "subcategory",
  filterLabel = "Filtra",
  initialFilter,
  initialSearchQuery,
  enableBrandFacet = false,
  scopeCountsToSearch = false,
  syncSearchToUrl = false,
}: CategoryExplorerProps) {
  const router = useRouter();
  const [sort, setSort] = useState<SortKey>("rilevanza");

  // Ricerca istantanea e disponibilità
  const [searchQuery, setSearchQuery] = useState<string>(
    (initialSearchQuery ?? "").trim(),
  );
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [onlyInStock, setOnlyInStock] = useState<boolean>(false);

  // Secondary facet filters
  const [brandFacetFilter, setBrandFacetFilter] = useState<string>("all");
  const [materialFilter, setMaterialFilter] = useState<string>("all");
  const [movementFilter, setMovementFilter] = useState<string>("all");
  const [stoneFilter, setStoneFilter] = useState<string>("all");
  const [genderFilter, setGenderFilter] = useState<string>("all");
  const [priceFilter, setPriceFilter] = useState<string>("all");

  const searchOptionsByProduct = useMemo(() => {
    const map = new Map<
      Product,
      { includeTags: boolean; extraText: string[]; variantCodes: Array<string | null | undefined> }
    >();
    for (const product of products) {
      const variants = getProductVariants(product);
      map.set(product, {
        includeTags: true,
        extraText: [
          product.shortDescription ?? "",
          product.attributes?.metal ?? "",
          product.attributes?.material ?? "",
          ...variants.map((v) => v.label),
        ],
        variantCodes: variants.map((v) => v.barcode),
      });
    }
    return map;
  }, [products]);

  const searchMatchedProducts = useMemo(() => {
    const q = deferredSearchQuery.trim();
    if (!q) return products;
    return rankProductSearchMatches(products, q, (p) =>
      searchOptionsByProduct.get(p),
    );
  }, [products, deferredSearchQuery, searchOptionsByProduct]);

  const countSource = scopeCountsToSearch ? searchMatchedProducts : products;

  const matchesPrimary = (product: Product, value: string): boolean => {
    if (filterType === "brand") return product.brandSlug === value;
    if (filterType === "category") return product.category === value;
    return product.subcategory === value;
  };

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const product of countSource) {
      const key =
        filterType === "brand"
          ? product.brandSlug
          : filterType === "category"
            ? product.category
            : product.subcategory;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [countSource, filterType]);

  // Nasconde sul frontend le opzioni primarie senza alcun prodotto
  const nonEmptyFilters = useMemo(
    () => filters.filter((f) => (counts.get(f.value) ?? 0) > 0),
    [filters, counts],
  );

  const resolvedInitialFilter =
    initialFilter &&
    (initialFilter === "all" || (counts.get(initialFilter) ?? 0) > 0)
      ? initialFilter
      : "all";

  const [active, setActive] = useState<string>(resolvedInitialFilter);

  const effectiveActive =
    active === "all" || (counts.get(active) ?? 0) > 0 ? active : "all";

  const baseProducts = useMemo(() => {
    if (effectiveActive === "all") return countSource;
    return countSource.filter((product) =>
      matchesPrimary(product, effectiveActive),
    );
  }, [countSource, effectiveActive, filterType]);

  const brandFacetOptions = useMemo(() => {
    if (!enableBrandFacet) return [];
    const map = new Map<string, { value: string; label: string; count: number }>();
    for (const product of baseProducts) {
      if (!product.brandSlug) continue;
      const prev = map.get(product.brandSlug);
      if (prev) prev.count += 1;
      else map.set(product.brandSlug, { value: product.brandSlug, label: product.brand, count: 1 });
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "it"));
  }, [enableBrandFacet, baseProducts]);

  const effectiveBrandFacet =
    brandFacetFilter === "all" ||
    brandFacetOptions.some((opt) => opt.value === brandFacetFilter)
      ? brandFacetFilter
      : "all";

  const handlePrimaryFilterChange = (nextActive: string) => {
    setActive(nextActive);
    const nextSubset =
      nextActive === "all"
        ? countSource
        : countSource.filter((product) => matchesPrimary(product, nextActive));
    if (
      brandFacetFilter !== "all" &&
      !nextSubset.some((p) => p.brandSlug === brandFacetFilter)
    ) {
      setBrandFacetFilter("all");
    }
    if (materialFilter !== "all" && !nextSubset.some((p) => matchesMaterial(p, materialFilter))) {
      setMaterialFilter("all");
    }
    if (movementFilter !== "all" && !nextSubset.some((p) => matchesMovement(p, movementFilter))) {
      setMovementFilter("all");
    }
    if (stoneFilter !== "all" && !nextSubset.some((p) => matchesStone(p, stoneFilter))) {
      setStoneFilter("all");
    }
    if (genderFilter !== "all" && !nextSubset.some((p) => matchesGender(p, genderFilter))) {
      setGenderFilter("all");
    }
    if (priceFilter !== "all" && !nextSubset.some((p) => matchesPrice(p, priceFilter))) {
      setPriceFilter("all");
    }
    if (onlyInStock && !nextSubset.some((p) => p.inStock && p.stockQuantity > 0)) {
      setOnlyInStock(false);
    }
  };

  const isOnlyJewelry = useMemo(
    () => products.length > 0 && products.every((p) => p.category === "gioielli"),
    [products],
  );
  const isOnlyWatches = useMemo(
    () => products.length > 0 && products.every((p) => p.category === "orologi"),
    [products],
  );
  const isOnlyHomeOrChristmas = useMemo(
    () =>
      products.length > 0 &&
      products.every((p) => p.category === "casa" || p.category === "natale"),
    [products],
  );
  const isOnlyAccessories = useMemo(
    () => products.length > 0 && products.every((p) => p.category === "accessori"),
    [products],
  );

  const materialOptions = useMemo(() => {
    const candidates = isOnlyJewelry
      ? [
          { value: "oro", label: "Oro (18 kt & 9 kt)" },
          { value: "argento", label: "Argento 925‰" },
          { value: "acciaio", label: "Acciaio 316L" },
          { value: "bronzo", label: "Bronzo placcato" },
        ]
      : isOnlyWatches
        ? [
            { value: "acciaio", label: "Acciaio 316L" },
            { value: "titanio", label: "Titanio" },
            { value: "pelle_silicone", label: "Pelle / Silicone" },
          ]
        : isOnlyHomeOrChristmas
          ? [
              { value: "porcellana_cristallo", label: "Porcellana / Cristallo" },
              { value: "legno_vetro", label: "Legno / Vetro" },
            ]
          : isOnlyAccessories
            ? [
                { value: "pelle_silicone", label: "Pelle" },
                { value: "acciaio", label: "Acciaio 316L" },
                { value: "argento", label: "Argento 925‰" },
              ]
            : [
                { value: "oro", label: "Oro (18 kt & 9 kt)" },
                { value: "argento", label: "Argento 925‰" },
                { value: "acciaio", label: "Acciaio 316L" },
                { value: "bronzo", label: "Bronzo placcato" },
                { value: "titanio", label: "Titanio" },
                { value: "pelle_silicone", label: "Pelle / Silicone" },
                { value: "porcellana_cristallo", label: "Porcellana / Cristallo" },
                { value: "legno_vetro", label: "Legno / Vetro" },
              ];

    return candidates.filter((opt) =>
      baseProducts.some((p) => matchesMaterial(p, opt.value)),
    );
  }, [
    baseProducts,
    isOnlyJewelry,
    isOnlyWatches,
    isOnlyHomeOrChristmas,
    isOnlyAccessories,
  ]);

  const materialAllLabel = isOnlyJewelry
    ? "Tutti i metalli"
    : "Tutti i materiali";

  const movementOptions = useMemo(
    () =>
      MOVEMENT_OPTIONS.filter((opt) =>
        baseProducts.some((p) => matchesMovement(p, opt.value)),
      ),
    [baseProducts],
  );

  const stoneOptions = useMemo(() => {
    if (isOnlyHomeOrChristmas || isOnlyAccessories) return [];
    return STONE_OPTIONS.filter((opt) =>
      baseProducts.some((p) => matchesStone(p, opt.value)),
    );
  }, [baseProducts, isOnlyHomeOrChristmas, isOnlyAccessories]);

  const genderOptions = useMemo(() => {
    const ordered: { value: string; label: string }[] = [
      { value: "donna", label: "Donna" },
      { value: "uomo", label: "Uomo" },
      { value: "unisex", label: "Unisex" },
    ];
    return ordered.filter((opt) =>
      baseProducts.some((p) => matchesGender(p, opt.value)),
    );
  }, [baseProducts]);

  const priceOptions = useMemo(
    () =>
      PRICE_OPTIONS.filter((opt) =>
        baseProducts.some((p) => matchesPrice(p, opt.value)),
      ),
    [baseProducts],
  );

  const inStockCount = useMemo(
    () => baseProducts.filter((p) => p.inStock && p.stockQuantity > 0).length,
    [baseProducts],
  );

  const hasMovements = movementOptions.length > 0;
  const hasGenderFacet = genderOptions.length >= 2;
  const hasMetals = materialOptions.length > 0;
  const hasStones = stoneOptions.length > 0;
  const hasPrices = priceOptions.length > 0;

  const hasActiveFacets =
    effectiveBrandFacet !== "all" ||
    materialFilter !== "all" ||
    movementFilter !== "all" ||
    stoneFilter !== "all" ||
    genderFilter !== "all" ||
    priceFilter !== "all" ||
    searchQuery.trim() !== "" ||
    onlyInStock;

  const clearSearchFilter = () => {
    setSearchQuery("");
    if (syncSearchToUrl) {
      router.replace("/ricerca");
    }
  };

  const resetAllFacets = () => {
    setBrandFacetFilter("all");
    setMaterialFilter("all");
    setMovementFilter("all");
    setStoneFilter("all");
    setGenderFilter("all");
    setPriceFilter("all");
    setSearchQuery("");
    setOnlyInStock(false);
    setActive("all");
    if (syncSearchToUrl) {
      router.replace("/ricerca");
    }
  };

  const visible = useMemo(() => {
    // 1. Primary filter (subcategory / brand / category) + search ranking
    let filtered = effectiveActive === "all"
      ? searchMatchedProducts
      : searchMatchedProducts.filter((p) => matchesPrimary(p, effectiveActive));

    // 1b. Brand facet filter (attivo in /ricerca)
    if (effectiveBrandFacet !== "all") {
      filtered = filtered.filter((p) => p.brandSlug === effectiveBrandFacet);
    }

    // 1c. Only products available in gioielleria
    if (onlyInStock) {
      filtered = filtered.filter((p) => p.inStock && p.stockQuantity > 0);
    }

    // 2. Material filter
    if (materialFilter !== "all") {
      filtered = filtered.filter((p) => matchesMaterial(p, materialFilter));
    }

    // 3. Movement filter
    if (movementFilter !== "all") {
      filtered = filtered.filter((p) => matchesMovement(p, movementFilter));
    }

    // 3b. Gender filter
    if (genderFilter !== "all") {
      filtered = filtered.filter((p) => matchesGender(p, genderFilter));
    }

    // 4. Stone filter
    if (stoneFilter !== "all") {
      filtered = filtered.filter((p) => matchesStone(p, stoneFilter));
    }

    // 5. Price filter
    if (priceFilter !== "all") {
      filtered = filtered.filter((p) => matchesPrice(p, priceFilter));
    }

    // 6. Sorting (rilevanza preserva il ranking da rankProductSearchMatches)
    const sorted = [...filtered];
    switch (sort) {
      case "prezzo-asc":
        sorted.sort((a, b) => a.price - b.price);
        break;
      case "prezzo-desc":
        sorted.sort((a, b) => b.price - a.price);
        break;
      case "novita":
        sorted.sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
        );
        break;
      default:
        break;
    }
    return sorted;
  }, [
    searchMatchedProducts,
    effectiveActive,
    filterType,
    effectiveBrandFacet,
    sort,
    materialFilter,
    movementFilter,
    stoneFilter,
    genderFilter,
    priceFilter,
    onlyInStock,
  ]);

  return (
    <section className="container-luxe py-14 sm:py-16">
      {/* Barra filtri primaria */}
      <div
        className={cn(
          "flex flex-col gap-6 border-b border-line pb-6 lg:flex-row lg:items-center",
          nonEmptyFilters.length > 0 ? "lg:justify-between" : "lg:justify-end",
        )}
      >
        {nonEmptyFilters.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 inline-flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-graphite-soft">
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.6} />
              {filterLabel}
            </span>
            <button
              type="button"
              onClick={() => handlePrimaryFilterChange("all")}
              className={cn(
                "rounded-full border px-4 py-2 text-xs font-medium transition-colors",
                effectiveActive === "all"
                  ? "border-gold bg-gold text-white"
                  : "border-line text-graphite hover:border-gold hover:text-gold",
              )}
            >
              Tutti
              <span className="ml-1.5 opacity-60">{countSource.length}</span>
            </button>
            {nonEmptyFilters.map((filter) => {
              const count = counts.get(filter.value) ?? 0;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => handlePrimaryFilterChange(filter.value)}
                  className={cn(
                    "rounded-full border px-4 py-2 text-xs font-medium transition-colors",
                    effectiveActive === filter.value
                      ? "border-gold bg-gold text-white"
                      : "border-line text-graphite hover:border-gold hover:text-gold",
                  )}
                >
                  {filter.label}
                  <span className="ml-1.5 opacity-60">{count}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex items-center gap-3 self-end lg:self-auto">
          <label
            htmlFor="sort"
            className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-graphite-soft"
          >
            Ordina
          </label>
          <select
            id="sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
            className="rounded-sm border border-line bg-white px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-gold"
          >
            {sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Barra filtri secondari su una sola riga desktop (faccette contestuali senza opzioni vuote) */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-line/60 pb-4 text-xs lg:flex-nowrap lg:overflow-x-auto">
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-graphite-soft">
          <Filter className="h-3 w-3 text-gold" />
          Filtri rapidi:
        </span>

        {/* Ricerca testuale libera */}
        <div className="relative w-full shrink-0 sm:w-44 lg:w-48 xl:w-52">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-graphite-soft"
            strokeWidth={1.8}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Cerca modello, brand o codice..."
            aria-label="Cerca modello, brand o codice"
            className="w-full min-w-0 rounded border border-line bg-white py-1 pl-8 pr-7 text-xs text-ink outline-none transition-colors placeholder:text-graphite-soft/70 focus:border-gold"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Cancella ricerca"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-graphite-soft transition-colors hover:bg-graphite/10 hover:text-graphite"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Brand contestuale (usato in /ricerca) */}
        {enableBrandFacet && brandFacetOptions.length > 0 && (
          <select
            value={effectiveBrandFacet}
            onChange={(e) => setBrandFacetFilter(e.target.value)}
            aria-label="Filtra per brand"
            className={cn(
              "shrink-0 rounded border px-2 py-1 text-xs outline-none transition-colors",
              effectiveBrandFacet !== "all"
                ? "border-gold bg-gold/10 font-medium text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
            )}
          >
            <option value="all">Tutti i brand</option>
            {brandFacetOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </select>
        )}

        {/* Metallo / Materiale contestuale */}
        {hasMetals && (
          <select
            value={materialFilter}
            onChange={(e) => setMaterialFilter(e.target.value)}
            aria-label={isOnlyJewelry ? "Filtra per metallo" : "Filtra per materiale"}
            className={cn(
              "shrink-0 rounded border px-2 py-1 text-xs outline-none transition-colors",
              materialFilter !== "all"
                ? "border-gold bg-gold/10 font-medium text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
            )}
          >
            <option value="all">{materialAllLabel}</option>
            {materialOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Movimento Orologi */}
        {hasMovements && (
          <select
            value={movementFilter}
            onChange={(e) => setMovementFilter(e.target.value)}
            aria-label="Filtra per movimento"
            className={cn(
              "shrink-0 rounded border px-2 py-1 text-xs outline-none transition-colors",
              movementFilter !== "all"
                ? "border-gold bg-gold/10 font-medium text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
            )}
          >
            <option value="all">Tutti i movimenti</option>
            {movementOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Pietre Preziose */}
        {hasStones && (
          <select
            value={stoneFilter}
            onChange={(e) => setStoneFilter(e.target.value)}
            aria-label="Filtra per gemme"
            className={cn(
              "shrink-0 rounded border px-2 py-1 text-xs outline-none transition-colors",
              stoneFilter !== "all"
                ? "border-gold bg-gold/10 font-medium text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
            )}
          >
            <option value="all">Tutte le gemme</option>
            {stoneOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Genere */}
        {hasGenderFacet && (
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value)}
            aria-label="Filtra per genere"
            className={cn(
              "shrink-0 rounded border px-2 py-1 text-xs outline-none transition-colors",
              genderFilter !== "all"
                ? "border-gold bg-gold/10 font-medium text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
            )}
          >
            <option value="all">Tutti i generi</option>
            {genderOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Fascia Prezzo */}
        {hasPrices && (
          <select
            value={priceFilter}
            onChange={(e) => setPriceFilter(e.target.value)}
            aria-label="Filtra per fascia di prezzo"
            className={cn(
              "shrink-0 rounded border px-2 py-1 text-xs outline-none transition-colors",
              priceFilter !== "all"
                ? "border-gold bg-gold/10 font-medium text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
            )}
          >
            <option value="all">Tutti i prezzi</option>
            {priceOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Disponibili in gioielleria */}
        <button
          type="button"
          disabled={inStockCount === 0 && !onlyInStock}
          onClick={() => setOnlyInStock((prev) => !prev)}
          aria-pressed={onlyInStock}
          title={
            inStockCount === 0
              ? "Nessun articolo attualmente disponibile in pronta consegna per questa selezione"
              : "Mostra solo articoli disponibili in gioielleria"
          }
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
            inStockCount === 0 && !onlyInStock
              ? "cursor-not-allowed border-line/60 bg-graphite/5 text-graphite-soft/50"
              : onlyInStock
                ? "border-gold bg-gold/10 text-gold"
                : "border-line bg-white text-graphite hover:border-graphite-soft",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              onlyInStock ? "bg-gold" : "bg-graphite-soft/50",
            )}
          />
          Solo disponibili
        </button>

        {/* Pulsante reset rapido */}
        {hasActiveFacets && (
          <button
            type="button"
            onClick={resetAllFacets}
            className="ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-graphite/10 px-2.5 py-1 text-[0.7rem] font-medium text-graphite transition-colors hover:bg-gold hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            Azzera
          </button>
        )}
      </div>

      {/* Conteggio e feedback */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-graphite-soft">
        <span>
          Mostrando <strong className="text-ink">{visible.length}</strong> {visible.length === 1 ? "prodotto" : "prodotti"}
          {hasActiveFacets && ` (filtrati da ${products.length} complessivi)`}
        </span>
        {searchQuery.trim() ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-[0.7rem] font-medium text-gold">
            Filtro attivo: «{searchQuery.trim()}»
            <button
              type="button"
              onClick={clearSearchFilter}
              aria-label="Rimuovi filtro ricerca"
              className="rounded-full p-0.5 transition-colors hover:bg-gold hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ) : null}
      </div>

      {/* Griglia */}
      {visible.length === 0 ? (
        <div className="py-24 text-center">
          <p className="font-serif text-xl text-graphite">
            Nessun prodotto trovato con questa combinazione di filtri.
          </p>
          {hasActiveFacets && (
            <button
              type="button"
              onClick={resetAllFacets}
              className="mt-4 inline-flex items-center gap-2 rounded-sm border border-gold px-4 py-2 text-xs font-semibold uppercase tracking-wider text-gold transition-colors hover:bg-gold hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reimposta tutti i filtri
            </button>
          )}
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-2 gap-x-5 gap-y-12 lg:grid-cols-4">
          {visible.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </section>
  );
}
