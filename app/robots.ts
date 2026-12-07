import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/cassa", "/api", "/checkout"],
      },
    ],
    sitemap: "https://www.oroeco.it/sitemap.xml",
  };
}
