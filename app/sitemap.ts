import type { MetadataRoute } from "next";
import { getLiveAllApprovedProducts } from "@/lib/liveCatalog";
import { isRemovedBrand } from "@/lib/brandPolicy";

export const dynamic = "force-dynamic";

const BASE_URL = "https://www.oroeco.it";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticPaths = [
    "",
    "/gioielli",
    "/orologi",
    "/accessori",
    "/casa",
    "/natale",
    "/brand",
    "/storia",
    "/appuntamento",
    "/spedizioni-e-resi",
    "/termini-e-condizioni",
    "/privacy-policy",
    "/cookie-policy",
  ];

  const entries: MetadataRoute.Sitemap = staticPaths.map((p) => ({
    url: `${BASE_URL}${p || "/"}`,
    lastModified: now,
    changeFrequency: p === "" ? "daily" : "weekly",
    priority: p === "" ? 1.0 : 0.8,
  }));

  try {
    const products = await getLiveAllApprovedProducts();
    const brandSlugs = new Set<string>();

    for (const product of products) {
      if (product.brandSlug && !isRemovedBrand(product.brandSlug)) {
        brandSlugs.add(product.brandSlug);
      }
      if (product.slug) {
        entries.push({
          url: `${BASE_URL}/prodotto/${product.slug}`,
          lastModified: now,
          changeFrequency: "weekly",
          priority: 0.7,
        });
      }
    }

    for (const slug of brandSlugs) {
      entries.push({
        url: `${BASE_URL}/brand/${slug}`,
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.75,
      });
    }
  } catch (err) {
    console.warn("[Sitemap] Fallback static sitemap only:", err);
  }

  return entries;
}
