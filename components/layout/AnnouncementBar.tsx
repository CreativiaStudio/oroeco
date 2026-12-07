'use client';

import { useEffect, useState } from "react";
import { CreditCard, Gift, ShieldCheck, Store, Truck } from "lucide-react";
import { DECEMBER_PICKUP_ONLY } from "@/lib/brandPolicy";

const defaultMessages = [
  {
    icon: Truck,
    text: "Spedizione assicurata gratuita sopra i 150 €",
  },
  {
    icon: Gift,
    text: "Confezione regalo inclusa",
  },
  {
    icon: ShieldCheck,
    text: "Consegna blindata in 24/48h",
  },
];

const decemberMessages = [
  {
    icon: Store,
    text: "A dicembre spedizioni disattive: acquista online e ritira in gioielleria",
  },
  {
    icon: CreditCard,
    text: "Acquisto online anche a rate · Ritiro gratuito a San Marzano sul Sarno",
  },
  {
    icon: Gift,
    text: "Confezione regalo inclusa · A dicembre aperti anche la domenica",
  },
];

const ROTATION_MS = 4500;

/** Barra annunci superiore, sempre visibile in cima al sito. */
export function AnnouncementBar() {
  const [activeIndex, setActiveIndex] = useState(0);
  const messages = DECEMBER_PICKUP_ONLY ? decemberMessages : defaultMessages;

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % messages.length);
    }, ROTATION_MS);

    return () => window.clearInterval(timer);
  }, [messages.length]);

  return (
    <div className="border-y border-[#dedede] bg-[#f7f3ec] text-[#4e423e]">
      <div className="container-luxe flex min-h-9 items-center justify-center py-1.5 xl:justify-between text-[0.64rem] sm:text-[0.7rem] font-serif uppercase tracking-[0.16em] sm:tracking-[0.22em]">
        <div
          className="grid min-h-6 items-center overflow-hidden"
          aria-live="polite"
        >
          {messages.map(({ icon: Icon, text }, index) => {
            const isActive = index === activeIndex;
            return (
              <span
                key={text}
                aria-hidden={!isActive}
                className={`col-start-1 row-start-1 flex items-center justify-center xl:justify-start gap-2 text-center transition-all duration-500 ease-out ${
                  isActive
                    ? "translate-y-0 opacity-100"
                    : "pointer-events-none translate-y-2 opacity-0"
                }`}
              >
                <Icon
                  className="h-3.5 w-3.5 shrink-0 text-gold"
                  strokeWidth={1.6}
                />
                <span className="text-[#4e423e]">{text}</span>
              </span>
            );
          })}
        </div>
        <span className="hidden xl:inline-flex items-center gap-2 text-[#6b615c] whitespace-nowrap">
          Gioielleria a San Marzano sul Sarno (SA) · dal 1992
        </span>
      </div>
    </div>
  );
}
