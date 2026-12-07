import type { Metadata } from "next";
import Link from "next/link";
import { RotateCcw, ShieldCheck, Store } from "lucide-react";
import {
  DECEMBER_PICKUP_ONLY,
  OFFICIAL_STORE_HOURS,
  STORE_CONTACT,
} from "@/lib/brandPolicy";

export const metadata: Metadata = {
  title: "Consegne, Ritiro in Sede e Resi — ORO&CO Gioielleria",
  description:
    "Informazioni sulle consegne e sul ritiro in gioielleria a San Marzano sul Sarno (a dicembre spedizioni disattive, solo ritiro in sede) e sul reso entro 14 giorni.",
};

export default function SpedizioniResiPage() {
  return (
    <main className="min-h-screen bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-4xl px-5 sm:px-8">
        {/* Header */}
        <div className="border-b border-[#E5E0D5] pb-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#FAF8F5] px-3.5 py-1 text-xs font-semibold uppercase tracking-widest text-[#C5A059] border border-[#E5E0D5]">
            <Store className="h-4 w-4" />
            <span>Consegne e Ritiro in Sede</span>
          </div>
          <h1 className="mt-4 font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-[#0A0A0A]">
            {DECEMBER_PICKUP_ONLY
              ? "Ritiro in Gioielleria, Spedizioni & Resi"
              : "Spedizioni Assicurate & Diritto di Recesso"}
          </h1>
          <p className="mt-3 text-sm text-graphite-soft">
            {DECEMBER_PICKUP_ONLY
              ? "A dicembre spedizioni disattive · Acquisto online attivo (anche a rate) con ritiro in gioielleria a San Marzano sul Sarno"
              : "Consegne in tutta Italia · Reso garantito entro 14 giorni"}
          </p>
        </div>

        {/* Avviso Dicembre */}
        {DECEMBER_PICKUP_ONLY && (
          <div className="mt-8 rounded-lg border border-[#C5A059]/60 bg-[#F7F3EC] p-6">
            <div className="flex items-start gap-3.5">
              <Store className="mt-0.5 h-6 w-6 shrink-0 text-[#9A7D43]" />
              <div className="space-y-2">
                <h2 className="font-serif text-xl font-semibold text-[#020202]">
                  Avviso per il mese di dicembre: spedizioni disattive, solo ritiro in gioielleria
                </h2>
                <p className="text-sm leading-relaxed text-[#4E423E]">
                  Per tutto il mese di dicembre abbiamo sospeso le spedizioni. Puoi comunque scegliere quello che preferisci sul sito, aggiungerlo al carrello e acquistarlo online — anche usando il pagamento a rate — ma il ritiro avviene esclusivamente in gioielleria, in Via Filippo Turati 30 a San Marzano sul Sarno.
                </p>
                <p className="text-xs text-[#4E423E]">
                  Orari: {OFFICIAL_STORE_HOURS.compact}. Le spedizioni assicurate riprenderanno regolarmente dopo le feste.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Content */}
        <div className="prose prose-neutral max-w-none pt-10 text-graphite space-y-8 leading-relaxed">
          {/* Section 1: Spedizioni / Ritiro */}
          <section className="space-y-4">
            <h2 className="font-serif text-2xl font-semibold text-[#0A0A0A] flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-[#C5A059]" />
              <span>1. Modalità di Consegna &amp; Ritiro in Gioielleria</span>
            </h2>
            <p className="text-sm">
              {DECEMBER_PICKUP_ONLY
                ? "Durante il mese di dicembre ogni acquisto effettuato sul sito viene preparato in gioielleria con astuccio, confezione regalo e certificato ufficiale di garanzia, pronto per essere ritirato direttamente al banco."
                : "Tutti i preziosi e gli orologi spediti dalla gioielleria ORO&CO viaggiano con copertura assicurativa integrale contro furto, smarrimento o danneggiamento durante il trasporto."}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F5] p-4 space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#C5A059] block">
                  {DECEMBER_PICKUP_ONLY ? "Ritiro in Sede" : "Costi di Spedizione"}
                </span>
                <p className="font-serif text-lg font-bold text-ink">
                  {DECEMBER_PICKUP_ONLY ? "Sempre Gratuito" : "Gratuita oltre 150 €"}
                </p>
                <p className="text-xs text-graphite-soft">
                  {DECEMBER_PICKUP_ONLY
                    ? "Acquista online, anche a rate, e ritira gratis in Via Filippo Turati 30 a San Marzano sul Sarno."
                    : "Per ordini inferiori a 150,00 €, il contributo fisso per la spedizione assicurata è di soli 9,90 €."}
                </p>
              </div>

              <div className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F5] p-4 space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#C5A059] block">
                  {DECEMBER_PICKUP_ONLY ? "Spedizioni a Dicembre" : "Tempi di Consegna"}
                </span>
                <p className="font-serif text-lg font-bold text-ink">
                  {DECEMBER_PICKUP_ONLY ? "Sospese a Dicembre" : "24 / 48 Ore"}
                </p>
                <p className="text-xs text-graphite-soft">
                  {DECEMBER_PICKUP_ONLY
                    ? "Nessuna spedizione tramite corriere nel mese di dicembre: ti aspettiamo in gioielleria, aperti anche la domenica."
                    : "Consegna rapida su tutto il territorio nazionale (72 ore per isole maggiori e zone remote) con tracciamento real-time."}
                </p>
              </div>

              <div className="rounded-lg border border-[#E5E0D5] bg-[#FAF8F5] p-4 space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#C5A059] block">
                  Confezione Regalo
                </span>
                <p className="font-serif text-lg font-bold text-ink">Astuccio e Garanzia</p>
                <p className="text-xs text-graphite-soft">
                  Ogni gioiello viene consegnato nel cofanetto ufficiale con shopper di gioielleria e certificato di garanzia.
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Reso */}
          <section className="space-y-4 pt-4">
            <h2 className="font-serif text-2xl font-semibold text-[#0A0A0A] flex items-center gap-2">
              <RotateCcw className="h-6 w-6 text-[#C5A059]" />
              <span>2. Diritto di Recesso &amp; Reso Semplice (14 Giorni)</span>
            </h2>
            <p className="text-sm">
              Ai sensi dell&apos;art. 52 del D.Lgs. 206/2005 (Codice del Consumo), hai il diritto di
              recedere dal contratto di acquisto, senza alcuna penalità e senza specificarne il
              motivo, entro il termine di <strong>14 (quattordici) giorni</strong> decorrenti dal
              giorno del ritiro o del ricevimento dei prodotti.
            </p>

            <div className="rounded-lg border border-[#E5E0D5] p-5 space-y-3 bg-white">
              <h3 className="font-serif text-base font-semibold text-[#0A0A0A]">
                Come Effettuare un Reso in 3 Passi:
              </h3>
              <ol className="list-decimal pl-5 space-y-2 text-xs">
                <li>
                  <strong>Notifica:</strong> invia una comunicazione scritta via email a{" "}
                  <a href="mailto:info@oroeco.it" className="text-[#C5A059] underline">
                    info@oroeco.it
                  </a>{" "}
                  o via WhatsApp al numero {STORE_CONTACT.whatsappDisplay} indicando il numero d&apos;ordine.
                </li>
                <li>
                  <strong>Confezione:</strong> riponi il gioiello nel suo cofanetto originale
                  completo di certificato di garanzia e sigillo intatto.
                </li>
                <li>
                  <strong>Riconsegna in sede:</strong> puoi riportare il prodotto direttamente in
                  gioielleria a San Marzano sul Sarno o concordare la modalità di rientro con il nostro staff.
                </li>
              </ol>
            </div>

            <p className="text-xs text-graphite-soft leading-relaxed">
              * Nota: per motivi di sicurezza e conformità, il diritto di recesso non si applica ai
              gioielli confezionati su misura o chiaramente personalizzati (es. incisioni
              personalizzate su fedi o anelli richieste dal cliente).
            </p>
          </section>
        </div>

        {/* Back Link */}
        <div className="mt-12 border-t border-[#E5E0D5] pt-6 flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
          <Link href="/" className="text-[#C5A059] hover:underline">
            &larr; Torna alla Gioielleria
          </Link>
          <Link href="/termini-e-condizioni" className="text-graphite-soft hover:text-black">
            Termini &amp; Condizioni &rarr;
          </Link>
        </div>
      </div>
    </main>
  );
}
