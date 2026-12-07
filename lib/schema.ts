import {
  DECEMBER_PICKUP_ONLY,
  isInStoreOnlyBrand,
  STORE_CONTACT,
} from "@/lib/brandPolicy";
import type { Product } from "@/types/product";

export const BASE_URL = "https://www.oroeco.it";
export const ORG_ID = `${BASE_URL}/#organization`;
export const WEBSITE_ID = `${BASE_URL}/#website`;
export const LOGO_URL =
  "https://pub-b188305c4a244b49b7f08a50cfc80bd0.r2.dev/logo-oroeco.jpeg";

/** Sostituisce eventuali occorrenze residue di "boutique" nel rispetto del Brand Vault. */
export function sanitizeBrandCopy(text: string): string {
  return String(text || "").replace(/\bboutique\b/gi, (match) =>
    match[0] === "B" ? "Gioielleria" : "gioielleria",
  );
}

/** Valida un codice GTIN/EAN/UPC secondo lo standard GS1 escludendo codici sintetici 809*. */
export function isValidGs1Gtin(raw?: string | null): boolean {
  const code = String(raw ?? "").trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  if (/^809\d{10}$/.test(code)) return false;
  if (/^(\d)\1+$/.test(code)) return false;

  const digits = code.split("").map(Number);
  const checkDigit = digits.pop()!;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const posFromRight = digits.length - i;
    sum += digits[i] * (posFromRight % 2 === 1 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return checkDigit === expected;
}

export function getShippingRateForPrice(price: number): string {
  if (DECEMBER_PICKUP_ONLY || price >= 150) return "0.00";
  return "9.90";
}

export function getOrganizationAndWebsiteSchema() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["Organization", "JewelryStore", "OnlineStore"],
        "@id": ORG_ID,
        name: "ORO&CO Gioielleria",
        legalName: "ORO&CO Gioielleria di Calabrese Speranza",
        alternateName: ["ORO&CO", "Gioielleria Oroeco"],
        url: BASE_URL,
        logo: {
          "@type": "ImageObject",
          "@id": `${BASE_URL}/#logo`,
          url: LOGO_URL,
          caption: "ORO&CO Gioielleria Logo Ufficiale",
          width: 1600,
          height: 1600,
        },
        image: LOGO_URL,
        description:
          "ORO&CO Gioielleria a San Marzano sul Sarno (SA) dal 1992: gioielli in oro e diamanti, orologeria Bulova, Locman e Paul Picot, accessori e articoli per la casa e Natale.",
        email: "info@oroeco.it",
        telephone: "+39 081 518 6476",
        vatID: "IT02187110651",
        foundingDate: "1992",
        priceRange: "€€",
        currenciesAccepted: "EUR",
        paymentAccepted:
          "Credit Card, Debit Card, Apple Pay, PayPal, Klarna, Scalapay, Satispay, Bank Transfer",
        address: {
          "@type": "PostalAddress",
          streetAddress: "Via Filippo Turati, 30",
          addressLocality: "San Marzano sul Sarno",
          addressRegion: "SA",
          postalCode: "84010",
          addressCountry: "IT",
        },
        openingHoursSpecification: [
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: "Monday",
            opens: "16:30",
            closes: "20:00",
          },
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: [
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
            ],
            opens: "09:00",
            closes: "13:00",
          },
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: [
              "Tuesday",
              "Wednesday",
              "Thursday",
              "Friday",
              "Saturday",
            ],
            opens: "16:30",
            closes: "20:00",
          },
          ...(DECEMBER_PICKUP_ONLY
            ? [
                {
                  "@type": "OpeningHoursSpecification",
                  dayOfWeek: "Sunday",
                  opens: "09:00",
                  closes: "13:00",
                },
                {
                  "@type": "OpeningHoursSpecification",
                  dayOfWeek: "Sunday",
                  opens: "16:30",
                  closes: "20:00",
                },
              ]
            : []),
        ],
        sameAs: [
          STORE_CONTACT.instagramHref,
          ...(STORE_CONTACT.facebookHref ? [STORE_CONTACT.facebookHref] : []),
        ],
        hasMerchantReturnPolicy: {
          "@type": "MerchantReturnPolicy",
          "@id": `${BASE_URL}/spedizioni-e-resi#return-policy`,
          applicableCountry: "IT",
          returnPolicyCategory:
            "https://schema.org/MerchantReturnFiniteReturnWindow",
          merchantReturnDays: 14,
          returnMethod: "https://schema.org/ReturnInStore",
          returnFees: "https://schema.org/FreeReturn",
          refundType: "https://schema.org/FullRefund",
          merchantReturnLink: `${BASE_URL}/spedizioni-e-resi`,
        },
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: BASE_URL,
        name: "ORO&CO Gioielleria",
        inLanguage: "it-IT",
        publisher: { "@id": ORG_ID },
      },
    ],
  };
}

const CATEGORY_LABELS: Record<string, string> = {
  gioielli: "Gioielli",
  orologi: "Orologi",
  accessori: "Accessori",
  casa: "Casa",
  natale: "Natale",
};

function buildAdditionalProperties(
  product: Product,
): Array<{ "@type": "PropertyValue"; name: string; value: string }> {
  const raw = (product.attributes ?? {}) as Record<string, unknown>;
  const props: Array<{ "@type": "PropertyValue"; name: string; value: string }> = [];

  const pushIfPresent = (label: string, val: unknown) => {
    if (Array.isArray(val) && val.length > 0) {
      props.push({ "@type": "PropertyValue", name: label, value: val.join(", ") });
    } else if (typeof val === "string" && val.trim()) {
      props.push({ "@type": "PropertyValue", name: label, value: val.trim() });
    } else if (typeof val === "number" && Number.isFinite(val)) {
      props.push({ "@type": "PropertyValue", name: label, value: String(val) });
    }
  };

  if (product.category === "gioielli") {
    pushIfPresent("Metallo", raw.metal ?? raw.Metallo);
    pushIfPresent("Caratura", raw.carats ?? raw.Caratura);
    pushIfPresent("Pietre", raw.stones ?? raw.Pietre);
    pushIfPresent("Taglio", raw.cut ?? raw.Taglio);
    pushIfPresent("Misura", raw.size ?? raw.Dimensioni);
  } else if (product.category === "orologi") {
    pushIfPresent("Movimento", raw.movement ?? raw.Movimento);
    pushIfPresent("Materiale cassa", raw.caseMaterial ?? raw["Materiale cassa"]);
    if (raw.caseDiameter) pushIfPresent("Diametro cassa", `${raw.caseDiameter} mm`);
    pushIfPresent("Impermeabilità", raw.waterResistance ?? raw["Impermeabilità"]);
  }

  pushIfPresent("Materiale", raw.material ?? raw.Materiale);
  pushIfPresent("Collezione", raw.collection ?? raw.Collezione);
  pushIfPresent("Genere", raw.gender ?? raw.Genere);
  pushIfPresent("Colore", raw.color ?? raw.Colore);

  return props;
}

export function getProductPageSchema(product: Product) {
  const canonicalProductUrl = `${BASE_URL}/prodotto/${product.slug}`;
  const validImages = (product.images || []).filter((u) => /^https?:\/\//i.test(u));
  const hasValidGtin = isValidGs1Gtin(product.barcode);
  const priceStr = Number(product.price || 0).toFixed(2);
  const shippingRate = getShippingRateForPrice(Number(product.price || 0));
  const categoryLabel = CATEGORY_LABELS[product.category] ?? product.category;
  const additionalProperty = buildAdditionalProperties(product);

  const productNode: Record<string, unknown> = {
    "@type": "Product",
    "@id": `${canonicalProductUrl}#product`,
    name: sanitizeBrandCopy(product.name),
    description: sanitizeBrandCopy(
      product.shortDescription || product.description || product.name,
    ),
    url: canonicalProductUrl,
    ...(validImages.length > 0 ? { image: validImages } : {}),
    sku: product.sku || product.id,
    mpn: product.sku || product.id,
    ...(hasValidGtin && product.barcode.length === 13
      ? { gtin13: product.barcode }
      : hasValidGtin
        ? { gtin: product.barcode }
        : {}),
    category: categoryLabel,
    brand: {
      "@type": "Brand",
      name: product.brand,
    },
    itemCondition: "https://schema.org/NewCondition",
    offers: {
      "@type": "Offer",
      "@id": `${canonicalProductUrl}#offer`,
      price: priceStr,
      priceCurrency: "EUR",
      availability:
        isInStoreOnlyBrand(product.brandSlug)
          ? "https://schema.org/InStoreOnly"
          : product.inStock && Number(product.stockQuantity || 0) > 0
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
      url: canonicalProductUrl,
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@id": ORG_ID },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: {
          "@type": "MonetaryAmount",
          value: shippingRate,
          currency: "EUR",
        },
        shippingDestination: {
          "@type": "DefinedRegion",
          addressCountry: "IT",
        },
      },
      hasMerchantReturnPolicy: {
        "@id": `${BASE_URL}/spedizioni-e-resi#return-policy`,
      },
    },
    ...(additionalProperty.length > 0 ? { additionalProperty } : {}),
  };

  const breadcrumbNode = {
    "@type": "BreadcrumbList",
    "@id": `${canonicalProductUrl}#breadcrumb`,
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: BASE_URL,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: categoryLabel,
        item: `${BASE_URL}/${product.category}`,
      },
      ...(product.brandSlug
        ? [
            {
              "@type": "ListItem",
              position: 3,
              name: product.brand,
              item: `${BASE_URL}/brand/${product.brandSlug}`,
            },
            {
              "@type": "ListItem",
              position: 4,
              name: product.name,
              item: canonicalProductUrl,
            },
          ]
        : [
            {
              "@type": "ListItem",
              position: 3,
              name: product.name,
              item: canonicalProductUrl,
            },
          ]),
    ],
  };

  return {
    "@context": "https://schema.org",
    "@graph": [productNode, breadcrumbNode],
  };
}
