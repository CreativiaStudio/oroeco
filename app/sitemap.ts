import type { MetadataRoute } from "next";
import { getLiveSitemapEntries } from "@/lib/liveCatalog";
import { isRemovedBrand } from "@/lib/brandPolicy";

export const revalidate = 3600;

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
    const productEntries = await getLiveSitemapEntries();
    const brandSlugs = new Set<string>();

    for (const entry of productEntries) {
      if (entry.brandSlug && !isRemovedBrand(entry.brandSlug)) {
        brandSlugs.add(entry.brandSlug);
      }
      if (entry.slug) {
        entries.push({
          url: `${BASE_URL}/prodotto/${entry.slug}`,
          lastModified: entry.updatedAt ? new Date(entry.updatedAt) : now,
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
