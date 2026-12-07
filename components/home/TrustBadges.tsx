import { BadgeCheck, Gift, ShieldCheck, Store } from "lucide-react";
import { LuxuryReveal } from "@/components/ui/LuxuryReveal";
import { DECEMBER_PICKUP_ONLY } from "@/lib/brandPolicy";

const badges = [
  {
    icon: BadgeCheck,
    title: "Autenticità e Certificato",
    text: "Ogni prezioso è corredato di certificato ufficiale e garanzia.",
  },
  DECEMBER_PICKUP_ONLY
    ? {
        icon: Store,
        title: "Ritiro in Gioielleria",
        text: "A dicembre le spedizioni sono disattive: puoi comprare online, anche a rate, e ritirare in sede a San Marzano sul Sarno.",
      }
    : {
        icon: ShieldCheck,
        title: "Spedizione Assicurata",
        text: "Consegna blindata e tracciata in 24/48h su tutto il territorio.",
      },
  {
    icon: Gift,
    title: "Confezione Regalo",
    text: "Astuccio firmato ORO&CO e biglietto personalizzato inclusi.",
  },
  {
    icon: Store,
    title: "Assistenza al Banco",
    text: "Consulenza e servizio post-vendita direttamente in gioielleria.",
  },
];

/** Quattro pilastri di garanzia con ingresso a cascata bidirezionale. */
export function TrustBadges() {
  return (
    <section className="border-t border-[#dedede] bg-[#f7f3ec]">
      <div className="container-luxe grid grid-cols-1 divide-y divide-[#dedede] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:divide-[#dedede]">
        {badges.map((badge, idx) => (
          <LuxuryReveal
            key={badge.title}
            variant="scale"
            delayMs={idx * 85}
            className="flex flex-col items-center gap-3 px-6 py-10 text-center"
          >
            <badge.icon className="h-6 w-6 text-gold" strokeWidth={1.25} />
            <h3 className="font-serif text-base uppercase tracking-[0.14em] text-[#020202]">
              {badge.title}
            </h3>
            <p className="max-w-[240px] text-xs leading-relaxed text-[#4e423e]">
              {badge.text}
            </p>
          </LuxuryReveal>
        ))}
      </div>
    </section>
  );
}
