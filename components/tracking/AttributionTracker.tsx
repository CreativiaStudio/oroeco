"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { captureAttribution } from "@/lib/attribution";
import { trackContact, trackPageView } from "@/lib/analytics";

/**
 * Inizializza l'attribuzione UTM/referrer/click-ID, registra le visualizzazioni pagina
 * first-party e traccia i click su WhatsApp e Telefono.
 */
export function AttributionTracker() {
  const pathname = usePathname();
  const lastTrackedRef = useRef<{ path: string; at: number } | null>(null);

  useEffect(() => {
    const attr = captureAttribution();
    if (attr) {
      const w = window as unknown as { dataLayer?: Record<string, unknown>[] };
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({
        event: "oroeco_attribution_ready",
        traffic_channel: attr.traffic_channel,
        utm_source: attr.utm_source || undefined,
        utm_medium: attr.utm_medium || undefined,
        utm_campaign: attr.utm_campaign || undefined,
      });
    }

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href") || "";
      if (href.includes("wa.me") || href.includes("api.whatsapp.com")) {
        trackContact("whatsapp", href);
      } else if (href.startsWith("tel:")) {
        trackContact("phone", href);
      }
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    const now = Date.now();
    const prev = lastTrackedRef.current;
    if (prev && prev.path === pathname && now - prev.at < 2000) {
      return;
    }
    lastTrackedRef.current = { path: pathname, at: now };
    trackPageView(pathname);
  }, [pathname]);

  return null;
}
