import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { CategoryExplorer } from "@/components/catalog/CategoryExplorer";
import { getLiveAllApprovedProducts } from "@/lib/liveCatalog";

export const dynamic = "force-dynamic";

const CATEGORY_FILTERS = [
  { value: "gioielli", label: "Gioielli" },
  { value: "orologi", label: "Orologi" },
  { value: "accessori", label: "Accessori" },
  { value: "casa", label: "Casa" },
  { value: "natale", label: "Natale" },
];

function extractSingleParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim();
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const q = extractSingleParam(params.q);
  return {
    title: q ? `Ricerca «${q}»` : "Ricerca Catalogo",
    description: q
      ? `Tutti gli articoli disponibili su ORO&CO Gioielleria per «${q}».`
      : "Cerca tra tutti i gioielli, gli orologi e gli oggetti d'autore disponibili su ORO&CO Gioielleria.",
    robots: { index: false, follow: true },
  };
}

export default async function RicercaPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; cat?: string | string[] }>;
}) {
  const params = await searchParams;
  const q = extractSingleParam(params.q);
  const initialCat = extractSingleParam(params.cat) || undefined;
  const products = await getLiveAllApprovedProducts();

  return (
    <>
      <section className="border-b border-[#DEDEDE] bg-[#F7F3EC]">
        <div className="container-luxe py-12 sm:py-16">
          <nav
            aria-label="Percorso"
            className="mb-5 flex items-center gap-1.5 text-[0.65rem] uppercase tracking-[0.18em] text-graphite-soft"
          >
            <Link href="/" className="transition-colors hover:text-gold">
              Home
            </Link>
            <ChevronRight className="h-3 w-3 opacity-60" strokeWidth={2} />
            <span className="text-gold">Ricerca</span>
          </nav>

          <span className="eyebrow">Catalogo Online ORO&amp;CO</span>
          <h1 className="mt-3 font-serif text-3xl leading-tight text-ink sm:text-4xl lg:text-[2.75rem]">
            {q ? `Risultati per «${q}»` : "Esplora il catalogo"}
          </h1>
          <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-graphite">
            {q
              ? "Tutti gli articoli disponibili corrispondenti alla tua ricerca, filtrabili per reparto, brand, materiale e prezzo."
              : "Cerca un gioiello, un orologio, un marchio o un codice articolo tra tutte le creazioni disponibili."}
          </p>

          <search className="mt-7 block max-w-xl">
            <form
              action="/ricerca"
              method="GET"
              className="flex items-center gap-2 rounded-sm border border-[#DEDEDE] bg-white px-3.5 shadow-[0_8px_24px_-20px_rgba(10,10,10,0.4)] focus-within:border-gold"
            >
              <Search className="h-4 w-4 shrink-0 text-gold" strokeWidth={1.8} />
              <label htmlFor="ricerca-page-input" className="sr-only">
                Cerca nel catalogo ORO&amp;CO
              </label>
              <input
                id="ricerca-page-input"
                name="q"
                type="search"
                defaultValue={q}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                placeholder="Cerca modello, brand o codice…"
                className="h-12 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-graphite-soft"
              />
              <button
                type="submit"
                className="shrink-0 rounded-sm bg-[#012236] px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-white transition-colors hover:bg-gold"
              >
                Cerca
              </button>
            </form>
          </search>
        </div>
      </section>

      <CategoryExplorer
        key={`${q}::${initialCat ?? "all"}`}
        products={products}
        filters={CATEGORY_FILTERS}
        filterType="category"
        filterLabel="Reparti"
        initialFilter={initialCat}
        initialSearchQuery={q}
        enableBrandFacet
        scopeCountsToSearch
        syncSearchToUrl
      />
    </>
  );
}
