import { NextResponse } from "next/server";
import {
  DECEMBER_PICKUP_ONLY,
  isInStoreOnlyBrand,
  isRemovedBrand,
} from "@/lib/brandPolicy";
import { getLiveAllApprovedProducts } from "@/lib/liveCatalog";
import {
  BASE_URL,
  getShippingRateForPrice,
  isValidGs1Gtin,
  sanitizeBrandCopy,
} from "@/lib/schema";
import type { Product } from "@/types/product";

export const dynamic = "force-dynamic";

function escapeXml(value: string): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getGoogleProductCategory(product: Product): string {
  const n = product.name.toLowerCase();
  switch (product.category) {
    case "orologi":
      return "201"; // Apparel & Accessories > Jewelry > Watches
    case "gioielli":
      if (/anell|verett|solitar|fede|fedin|trilogy/.test(n)) return "200";
      if (/braccial/.test(n)) return "191";
      if (/collan|girocoll|pendent|caten/.test(n)) return "196";
      if (/orecchin/.test(n)) return "194";
      if (/charm|ciondol/.test(n)) return "192";
      return "188";
    case "accessori":
      return "167";
    case "natale":
      return "1009";
    case "casa":
    default:
      return "696";
  }
}

function buildHighlights(product: Product): string[] {
  const raw = (product.attributes ?? {}) as Record<string, unknown>;
  const list: string[] = [
    `Rivenditore autorizzato ${product.brand} — ORO&CO dal 1992`,
    "Certificato di autenticità e garanzia ufficiale 24 mesi",
    "Confezione regalo ufficiale con astuccio inclusa",
  ];

  if (product.category === "gioielli" && typeof raw.metal === "string" && raw.metal.trim()) {
    list.push(`Metallo: ${raw.metal.trim()}`);
  } else if (product.category === "orologi" && typeof raw.movement === "string" && raw.movement.trim()) {
    list.push(`Movimento: ${raw.movement.trim()}`);
  } else if (typeof raw.material === "string" && raw.material.trim()) {
    list.push(`Materiale: ${raw.material.trim()}`);
  }

  if (DECEMBER_PICKUP_ONLY) {
    list.push("Acquisto online anche a rate · Ritiro gratuito a San Marzano sul Sarno");
  }

  return list.slice(0, 6);
}

function buildDetails(product: Product): Array<{ name: string; value: string }> {
  const raw = (product.attributes ?? {}) as Record<string, unknown>;
  const candidates: Array<[string, unknown]> = [
    ...(product.category === "gioielli"
      ? ([["Metallo", raw.metal ?? raw.Metallo]] as Array<[string, unknown]>)
      : []),
    ["Materiale", raw.material ?? raw.Materiale],
    ["Collezione", raw.collection ?? raw.Collezione],
    ["Movimento", product.category === "orologi" ? raw.movement ?? raw.Movimento : undefined],
    ["Genere", raw.gender ?? raw.Genere],
    ["Colore", raw.color ?? raw.Colore],
    ["Misura", raw.size ?? raw.Dimensioni],
  ];

  const out: Array<{ name: string; value: string }> = [];
  for (const [name, val] of candidates) {
    if (typeof val === "string" && val.trim()) {
      out.push({ name, value: val.trim().slice(0, 140) });
    } else if (typeof val === "number" && Number.isFinite(val)) {
      out.push({ name, value: String(val) });
    }
  }
  return out.slice(0, 6);
}

export async function GET() {
  try {
    const allProducts = await getLiveAllApprovedProducts();
    const seenIds = new Set<string>();

    const itemsXml = allProducts
      .map((product) => {
        if (product.approvalStatus !== "approved") return "";
        if (!product.slug || !Number.isFinite(product.price) || product.price <= 0) return "";
        if (isInStoreOnlyBrand(product.brandSlug) || isRemovedBrand(product.brandSlug)) return "";

        const validImages = (product.images || []).filter((u) => /^https?:\/\//i.test(u));
        if (validImages.length === 0) return "";

        const rawId = (product.sku || product.id)
          .replace(/[^a-zA-Z0-9_-]/g, "_")
          .slice(0, 50);
        if (!rawId || seenIds.has(rawId)) return "";
        seenIds.add(rawId);

        const primaryImage = validImages[0];
        const additionalImages = validImages.slice(1, 11);
        const productUrl = `${BASE_URL}/prodotto/${product.slug}`;
        const availability =
          product.inStock && Number(product.stockQuantity || 0) > 0
            ? "in_stock"
            : "out_of_stock";

        const title = sanitizeBrandCopy(product.name).slice(0, 150);
        const description = sanitizeBrandCopy(
          product.description ||
            product.shortDescription ||
            `${product.name} (${product.brand}) disponibile presso ORO&CO Gioielleria dal 1992.`,
        ).slice(0, 4800);

        const shippingPrice = getShippingRateForPrice(product.price);
        const shippingService = DECEMBER_PICKUP_ONLY
          ? "Ritiro gratuito in Gioielleria"
          : Number(shippingPrice) === 0
            ? "Spedizione Assicurata Gratuita"
            : "Spedizione Assicurata Italia";

        const hasValidGtin = isValidGs1Gtin(product.barcode);
        const highlights = buildHighlights(product);
        const details = buildDetails(product);

        const additionalImgXml = additionalImages
          .map((img) => `      <g:additional_image_link>${escapeXml(img)}</g:additional_image_link>`)
          .join("\n");

        const highlightsXml = highlights
          .map((h) => `      <g:product_highlight>${escapeXml(h)}</g:product_highlight>`)
          .join("\n");

        const detailsXml = details
          .map(
            (d) =>
              `      <g:product_detail>\n        <g:section_name>Specifiche</g:section_name>\n        <g:attribute_name>${escapeXml(d.name)}</g:attribute_name>\n        <g:attribute_value>${escapeXml(d.value)}</g:attribute_value>\n      </g:product_detail>`,
          )
          .join("\n");

        return `    <item>
      <g:id>${escapeXml(rawId)}</g:id>
      <g:title>${escapeXml(title)}</g:title>
      <g:description>${escapeXml(description)}</g:description>
      <g:link>${escapeXml(productUrl)}</g:link>
      <g:image_link>${escapeXml(primaryImage)}</g:image_link>
${additionalImgXml ? additionalImgXml + "\n" : ""}      <g:availability>${availability}</g:availability>
      <g:price>${product.price.toFixed(2)} EUR</g:price>
      <g:brand>${escapeXml(product.brand)}</g:brand>
      <g:condition>new</g:condition>
      <g:google_product_category>${getGoogleProductCategory(product)}</g:google_product_category>
      <g:product_type>${escapeXml(`${product.category} > ${product.subcategoryLabel || product.brand}`)}</g:product_type>
      <g:mpn>${escapeXml((product.sku || product.id).slice(0, 70))}</g:mpn>
${hasValidGtin ? `      <g:gtin>${escapeXml(product.barcode.trim())}</g:gtin>\n` : ""}      <g:shipping>
        <g:country>IT</g:country>
        <g:service>${escapeXml(shippingService)}</g:service>
        <g:price>${shippingPrice} EUR</g:price>
      </g:shipping>
${highlightsXml}
${detailsXml ? detailsXml + "\n" : ""}    </item>`;
      })
      .filter(Boolean)
      .join("\n");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>ORO&amp;CO Gioielleria — Catalogo Prodotti</title>
    <link>${escapeXml(BASE_URL)}</link>
    <description>Feed prodotti ufficiale Google Merchant Center di ORO&amp;CO Gioielleria (San Marzano sul Sarno, dal 1992).</description>
${itemsXml}
  </channel>
</rss>`;

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
      },
    });
  } catch (err) {
    console.error("[Merchant Feed Error]", err);
    return NextResponse.json(
      { error: "Impossibile generare il feed prodotti." },
      { status: 500 },
    );
  }
}
