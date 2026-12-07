import { NextResponse } from "next/server";
import { DECEMBER_PICKUP_ONLY, OFFICIAL_STORE_HOURS, STORE_CONTACT } from "@/lib/brandPolicy";

export const dynamic = "force-static";

export function GET() {
  const deliveryPolicy = DECEMBER_PICKUP_ONLY
    ? "A dicembre le spedizioni sono disattive: è possibile acquistare online (anche con pagamento a rate tramite Klarna, PayPal e Scalapay) con ritiro gratuito esclusivamente in gioielleria a San Marzano sul Sarno."
    : "Spedizione assicurata gratuita oltre 150 EUR o ritiro gratuito in gioielleria a San Marzano sul Sarno.";

  const body = `# ORO&CO Gioielleria — Profilo Ufficiale

> Gioielleria e orologeria dal 1992 a San Marzano sul Sarno (SA), gestita dalla famiglia Calabrese.

## Dati Attività
- Nome: ORO&CO Gioielleria (ORO&CO Gioielleria di Calabrese Speranza)
- P.IVA: 02187110651
- Indirizzo: ${STORE_CONTACT.address}
- Telefono: ${STORE_CONTACT.phoneDisplay}
- WhatsApp: ${STORE_CONTACT.whatsappDisplay}
- Email: info@oroeco.it
- Orari: ${OFFICIAL_STORE_HOURS.compact}

## Politica Ordini e Consegne
- ${deliveryPolicy}
- Reso garantito entro 14 giorni secondo Codice del Consumo: https://www.oroeco.it/spedizioni-e-resi

## Sezioni Principali
- Home: https://www.oroeco.it/
- Gioielli: https://www.oroeco.it/gioielli
- Orologi: https://www.oroeco.it/orologi
- Accessori: https://www.oroeco.it/accessori
- Casa e Arredo: https://www.oroeco.it/casa
- Speciale Natale: https://www.oroeco.it/natale
- Brand Ufficiali: https://www.oroeco.it/brand
- La Nostra Storia: https://www.oroeco.it/storia
- Prenota Appuntamento al Banco: https://www.oroeco.it/appuntamento
- Sitemap XML: https://www.oroeco.it/sitemap.xml
- Feed Prodotti: https://www.oroeco.it/feed/google-merchant.xml
`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
