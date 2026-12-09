import type { Metadata } from "next";
import { PageHero } from "@/components/catalog/PageHero";
import { CategoryExplorer } from "@/components/catalog/CategoryExplorer";
import { getLiveProductsByCategory } from "@/lib/liveCatalog";
import { categoryCopy, subcategoriesByCategory } from "@/lib/navigation";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Casa — Posate, Cristalli, Porcellane e Profumatori",
  description:
    "Oggetti d'arte per la casa firmati Villeroy e Lladró: servizi di posate, bicchieri in cristallo, vasi, statue in porcellana e profumatori d'ambiente.",
};

export default async function CasaPage({
  searchParams,
}: {
  searchParams: Promise<{ sub?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialFilter = Array.isArray(params.sub) ? params.sub[0] : params.sub;
  const copy = categoryCopy.casa;
  const products = await getLiveProductsByCategory("casa");
  const filters = subcategoriesByCategory.casa.map((item) => ({
    value: item.slug,
    label: item.label,
  }));

  return (
    <>
      <PageHero
        eyebrow={copy.eyebrow}
        title={copy.title}
        description={copy.description}
        image={copy.image}
        breadcrumb={[{ label: "Home", href: "/" }, { label: "Casa" }]}
      />
      <CategoryExplorer
        key={initialFilter ?? "all"}
        products={products}
        filters={filters}
        filterLabel="Categorie"
        initialFilter={initialFilter}
      />
    </>
  );
}
