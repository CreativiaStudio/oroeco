"use client";

export type TrafficChannel =
  | "google_paid"
  | "instagram_paid"
  | "facebook_paid"
  | "instagram_organic"
  | "facebook_organic"
  | "google_organic"
  | "email"
  | "referral"
  | "direct"
  | "other";

export interface AttributionData {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content: string;
  utm_term: string;
  gclid: string;
  gbraid: string;
  wbraid: string;
  fbclid: string;
  ttclid: string;
  landing_page: string;
  referrer: string;
  traffic_channel: TrafficChannel;
  captured_at: string;
}

const SESSION_KEY = "oroeco_attribution_v1";

const INTERNAL_HOSTS = new Set(["oroeco.it", "www.oroeco.it", "oroeco.vercel.app"]);

function extractHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function classifyTrafficChannel(params: {
  utmSource: string;
  utmMedium: string;
  gclid: string;
  gbraid: string;
  wbraid: string;
  fbclid: string;
  referrer: string;
}): TrafficChannel {
  const src = params.utmSource.toLowerCase();
  const med = params.utmMedium.toLowerCase();
  const refHost = extractHost(params.referrer);
  const isPaidMedium = /^(cpc|ppc|paid|paid_social|paidsocial|cpm|display|retargeting)$/.test(med);

  if (params.gclid || params.gbraid || params.wbraid || (src.includes("google") && isPaidMedium)) {
    return "google_paid";
  }

  if (src === "ig" || src.includes("instagram") || refHost.includes("instagram.com")) {
    return isPaidMedium || Boolean(params.fbclid) ? "instagram_paid" : "instagram_organic";
  }

  if (
    src === "fb" ||
    src.includes("facebook") ||
    src.includes("meta") ||
    refHost.includes("facebook.com") ||
    refHost.includes("fb.com")
  ) {
    return isPaidMedium || Boolean(params.fbclid) ? "facebook_paid" : "facebook_organic";
  }

  if (med === "email" || src === "newsletter" || src === "email") {
    return "email";
  }

  if (refHost.includes("google.") && !isPaidMedium) {
    return "google_organic";
  }

  if (src && isPaidMedium) {
    return "other";
  }

  if (refHost && !INTERNAL_HOSTS.has(refHost)) {
    return "referral";
  }

  if (!src && !refHost) {
    return "direct";
  }

  return "other";
}

function readStoredAttribution(): AttributionData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AttributionData;
  } catch {
    return null;
  }
}

/**
 * Cattura parametri UTM / Click ID all'atterraggio nella sola sessionStorage
 * (nessun cookie persistente pre-consenso). Preserva la prima sorgente della sessione
 * a meno che non arrivino nuovi UTM o Click ID espliciti.
 */
export function captureAttribution(): AttributionData | null {
  if (typeof window === "undefined") return null;

  const url = new URL(window.location.href);
  const sp = url.searchParams;
  const utmSource = (sp.get("utm_source") || "").trim();
  const utmMedium = (sp.get("utm_medium") || "").trim();
  const utmCampaign = (sp.get("utm_campaign") || "").trim();
  const utmContent = (sp.get("utm_content") || "").trim();
  const utmTerm = (sp.get("utm_term") || "").trim();
  const gclid = (sp.get("gclid") || "").trim();
  const gbraid = (sp.get("gbraid") || "").trim();
  const wbraid = (sp.get("wbraid") || "").trim();
  const fbclid = (sp.get("fbclid") || "").trim();
  const ttclid = (sp.get("ttclid") || "").trim();

  const hasExplicitParams = Boolean(
    utmSource || utmMedium || utmCampaign || gclid || gbraid || wbraid || fbclid || ttclid,
  );

  const existing = readStoredAttribution();
  if (existing && !hasExplicitParams) {
    return existing;
  }

  const rawReferrer = document.referrer || "";
  const refHost = extractHost(rawReferrer);
  const externalReferrer = refHost && !INTERNAL_HOSTS.has(refHost) ? rawReferrer : "";

  const data: AttributionData = {
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    utm_content: utmContent,
    utm_term: utmTerm,
    gclid,
    gbraid,
    wbraid,
    fbclid,
    ttclid,
    landing_page: window.location.pathname + window.location.search,
    referrer: externalReferrer,
    traffic_channel: classifyTrafficChannel({
      utmSource,
      utmMedium,
      gclid,
      gbraid,
      wbraid,
      fbclid,
      referrer: externalReferrer,
    }),
    captured_at: new Date().toISOString(),
  };

  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch {
    // Ignora errori di storage in modalità privata restrittiva
  }

  return data;
}

export function getAttribution(): AttributionData | null {
  return readStoredAttribution() || captureAttribution();
}
