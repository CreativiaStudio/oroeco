import crypto from "node:crypto";
import { parseFatturaPaXml } from "@/lib/fatturaPaParser";
import type { getServiceSupabase } from "@/lib/supabase";
import { fetchAllPaged } from "@/lib/supabasePagination";

export type SdiEnvironment = "test" | "prod";

export interface SdiConfigSummary {
  provider: string;
  mode: SdiEnvironment;
  codiceDestinatario: string;
  configured: boolean;
  hasTestCreds: boolean;
  hasProdCreds: boolean;
  webhookConfigured: boolean;
  endpoint: string;
}

export interface FatturaInviataResponse {
  id: number;
  sdi_identificativo: number | null;
  sdi_nome_file: string;
  sdi_fattura?: string;
  sdi_stato: "INVI" | "PREN" | "ERRO" | string;
  sdi_messaggio: string | null;
}

export interface FatturaAggiornamentoItem {
  ricezione: 0 | 1 | number;
  id: number;
  partita_iva?: string;
  sdi_fattura_base64?: string;
  sdi_fattura_xml?: string;
  sdi_identificativo?: number | null;
  sdi_stato?: string;
  sdi_data_aggiornamento?: string;
  sdi_messaggio?: string | null;
  sdi_nome_file?: string;
  origine?: string;
  test?: 0 | 1 | "0" | "1" | boolean;
  dati_documento?: {
    mittente?: Record<string, unknown>;
    destinatario?: Record<string, unknown>;
    documento?: Record<string, unknown>;
    righe?: Array<Record<string, unknown>>;
    num_allegati?: number;
    num_corpi?: number;
  };
}

export function getSdiMode(): SdiEnvironment {
  return (process.env.SDI_MODE || "").trim().toLowerCase() === "prod" ? "prod" : "test";
}

export function getSdiEndpoint(mode: SdiEnvironment = getSdiMode()): string {
  return mode === "prod"
    ? "https://fattura-elettronica-api.it/ws2.0/prod"
    : "https://fattura-elettronica-api.it/ws2.0/test";
}

export function getSdiCredentials(mode: SdiEnvironment = getSdiMode()): {
  clientId: string;
  clientSecret: string;
} | null {
  const clientId = (
    mode === "prod" ? process.env.SDI_CLIENT_ID_PROD : process.env.SDI_CLIENT_ID_TEST
  )?.trim();
  const clientSecret = (
    mode === "prod" ? process.env.SDI_CLIENT_SECRET_PROD : process.env.SDI_CLIENT_SECRET_TEST
  )?.trim();

  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function getSdiConfigSummary(): SdiConfigSummary {
  const mode = getSdiMode();
  const hasTestCreds = Boolean(
    process.env.SDI_CLIENT_ID_TEST?.trim() && process.env.SDI_CLIENT_SECRET_TEST?.trim(),
  );
  const hasProdCreds = Boolean(
    process.env.SDI_CLIENT_ID_PROD?.trim() && process.env.SDI_CLIENT_SECRET_PROD?.trim(),
  );
  const configured = mode === "prod" ? hasProdCreds : hasTestCreds;

  return {
    provider: (process.env.SDI_PROVIDER || "fattura_elettronica_api").trim(),
    mode,
    codiceDestinatario: (process.env.SDI_CODICE_DESTINATARIO || "5NYCUR5").trim().toUpperCase(),
    configured,
    hasTestCreds,
    hasProdCreds,
    webhookConfigured: Boolean(process.env.SDI_WEBHOOK_TOKEN?.trim()),
    endpoint: getSdiEndpoint(mode),
  };
}

function buildBasicAuthHeader(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")}`;
}

async function parseProviderError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `HTTP ${res.status}`;
  try {
    const json = JSON.parse(text) as { error?: string; message?: string };
    return json.error || json.message || `HTTP ${res.status}: ${text.slice(0, 240)}`;
  } catch {
    return `HTTP ${res.status}: ${text.slice(0, 240)}`;
  }
}

export async function testSdiAuthentication(mode: SdiEnvironment = getSdiMode()): Promise<{
  ok: boolean;
  mode: SdiEnvironment;
  tokenExpires?: string;
  error?: string;
}> {
  const creds = getSdiCredentials(mode);
  if (!creds) {
    return {
      ok: false,
      mode,
      error: `Credenziali SDI (${mode.toUpperCase()}) non configurate sul server.`,
    };
  }

  try {
    const res = await fetch(`${getSdiEndpoint(mode)}/authentication`, {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(creds.clientId, creds.clientSecret),
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, mode, error: await parseProviderError(res) };
    }

    const data = (await res.json()) as { token?: string; expires?: string };
    if (!data.token) {
      return { ok: false, mode, error: "Risposta /authentication priva di token." };
    }

    return { ok: true, mode, tokenExpires: data.expires };
  } catch (err) {
    return {
      ok: false,
      mode,
      error: err instanceof Error ? err.message : "Errore di rete verso Fattura Elettronica API",
    };
  }
}

export async function sendFatturaXml(
  xml: string,
  mode: SdiEnvironment = getSdiMode(),
): Promise<{
  ok: boolean;
  mode: SdiEnvironment;
  data?: FatturaInviataResponse;
  error?: string;
}> {
  const creds = getSdiCredentials(mode);
  if (!creds) {
    return {
      ok: false,
      mode,
      error: `Credenziali SDI (${mode.toUpperCase()}) non configurate sul server.`,
    };
  }

  try {
    const res = await fetch(`${getSdiEndpoint(mode)}/fatture`, {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(creds.clientId, creds.clientSecret),
        "Content-Type": "application/xml",
        Accept: "application/json",
      },
      body: xml,
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, mode, error: await parseProviderError(res) };
    }

    const data = (await res.json()) as FatturaInviataResponse;
    return { ok: true, mode, data };
  } catch (err) {
    return {
      ok: false,
      mode,
      error: err instanceof Error ? err.message : "Errore di trasmissione XML allo SDI",
    };
  }
}

export async function sendFatturaJson(
  input: Record<string, unknown>,
  mode: SdiEnvironment = getSdiMode(),
): Promise<{
  ok: boolean;
  mode: SdiEnvironment;
  data?: FatturaInviataResponse;
  error?: string;
}> {
  const creds = getSdiCredentials(mode);
  if (!creds) {
    return {
      ok: false,
      mode,
      error: `Credenziali SDI (${mode.toUpperCase()}) non configurate sul server.`,
    };
  }

  try {
    const res = await fetch(`${getSdiEndpoint(mode)}/fatture`, {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(creds.clientId, creds.clientSecret),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, mode, error: await parseProviderError(res) };
    }

    const data = (await res.json()) as FatturaInviataResponse;
    return { ok: true, mode, data };
  } catch (err) {
    return {
      ok: false,
      mode,
      error: err instanceof Error ? err.message : "Errore di trasmissione JSON allo SDI",
    };
  }
}

export async function fetchSdiUpdates(
  params: {
    solo_ricezioni?: boolean;
    solo_trasmissioni?: boolean;
    unread?: boolean;
    per_page?: number;
    page?: number;
  } = {},
  mode: SdiEnvironment = getSdiMode(),
): Promise<{
  ok: boolean;
  mode: SdiEnvironment;
  items?: FatturaAggiornamentoItem[];
  error?: string;
}> {
  const creds = getSdiCredentials(mode);
  if (!creds) {
    return {
      ok: false,
      mode,
      error: `Credenziali SDI (${mode.toUpperCase()}) non configurate sul server.`,
    };
  }

  const query = new URLSearchParams();
  if (params.solo_ricezioni !== undefined) query.set("solo_ricezioni", String(params.solo_ricezioni));
  if (params.solo_trasmissioni !== undefined) {
    query.set("solo_trasmissioni", String(params.solo_trasmissioni));
  }
  if (params.unread !== undefined) query.set("unread", String(params.unread));
  if (params.per_page !== undefined) query.set("per_page", String(params.per_page));
  if (params.page !== undefined) query.set("page", String(params.page));

  const qs = query.toString();
  const url = `${getSdiEndpoint(mode)}/fatture${qs ? `?${qs}` : ""}`;

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: buildBasicAuthHeader(creds.clientId, creds.clientSecret),
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, mode, error: await parseProviderError(res) };
    }

    const items = (await res.json()) as FatturaAggiornamentoItem[];
    return { ok: true, mode, items: Array.isArray(items) ? items : [] };
  } catch (err) {
    return {
      ok: false,
      mode,
      error: err instanceof Error ? err.message : "Errore di lettura aggiornamenti SDI",
    };
  }
}

export async function fetchFatturaPdf(
  providerDocId: number,
  mode: SdiEnvironment = getSdiMode(),
): Promise<{
  ok: boolean;
  buffer?: ArrayBuffer;
  contentType?: string;
  error?: string;
}> {
  const creds = getSdiCredentials(mode);
  if (!creds) {
    return {
      ok: false,
      error: `Credenziali SDI (${mode.toUpperCase()}) non configurate sul server.`,
    };
  }

  if (!Number.isInteger(providerDocId) || providerDocId <= 0) {
    return { ok: false, error: "ID documento SDI non valido." };
  }

  try {
    const res = await fetch(`${getSdiEndpoint(mode)}/fatture/${providerDocId}/pdf`, {
      method: "GET",
      headers: {
        Authorization: buildBasicAuthHeader(creds.clientId, creds.clientSecret),
        Accept: "application/pdf",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, error: await parseProviderError(res) };
    }

    const buffer = await res.arrayBuffer();
    return {
      ok: true,
      buffer,
      contentType: res.headers.get("content-type") || "application/pdf",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Errore scaricamento PDF da SDI",
    };
  }
}

export function verifySdiWebhookToken(req: Request): boolean {
  const expected = (process.env.SDI_WEBHOOK_TOKEN || "").trim();
  if (!expected) return false;

  const authHeader = (req.headers.get("authorization") || "").trim();
  if (!authHeader.toLowerCase().startsWith("bearer ")) return false;
  const provided = authHeader.slice(7).trim();
  if (!provided) return false;

  const expectedHash = crypto.createHash("sha256").update(expected, "utf8").digest();
  const providedHash = crypto.createHash("sha256").update(provided, "utf8").digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

export function mapProviderStatusToSaleStatus(
  sdiStato: string | undefined | null,
): "pending" | "sent" | "accepted" | "rejected" {
  const norm = String(sdiStato || "").trim().toUpperCase();
  if (norm === "CONS" || norm === "NONC" || norm === "ACCE" || norm === "DECO") {
    return "accepted";
  }
  if (norm === "ERRO" || norm === "RIFI") {
    return "rejected";
  }
  if (norm === "INVI" || norm === "PREN") {
    return "sent";
  }
  return "pending";
}

function asCleanString(val: unknown): string | null {
  if (typeof val !== "string" && typeof val !== "number") return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function normalizeIsoDate(raw: string | null): string | null {
  if (!raw) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return m ? m[1] : null;
}

function decodeXmlBasic(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function extractXmlTag(block: string, tagName: string): string | null {
  const re = new RegExp(
    `<(?:[\\w.-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${tagName}>`,
    "i",
  );
  const m = re.exec(block);
  return m ? decodeXmlBasic(m[1]) : null;
}

function extractXmlBlock(xml: string, tagName: string): string {
  const re = new RegExp(
    `<(?:[\\w.-]+:)?${tagName}\\b[^>]*>[\\s\\S]*?<\\/(?:[\\w.-]+:)?${tagName}>`,
    "i",
  );
  const m = re.exec(xml);
  return m ? m[0] : "";
}

export const FISCAL_ARCHIVE_BUCKET = "oroeco-fiscal-archive";

/**
 * Calcola i prossimi progressivi reali (Fattura attiva 2026 es. "4" e Autofattura estera es. "41/RC")
 * interrogando i documenti di produzione esistenti nell'anno richiesto.
 */
export async function computeNextInvoiceNumbers(
  supabase: ReturnType<typeof getServiceSupabase>,
  year = new Date().getFullYear(),
): Promise<{
  year: number;
  nextActiveNumber: string;
  lastActiveNumber: string | null;
  nextRcNumber: string;
  lastRcNumber: string | null;
}> {
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  const data = await fetchAllPaged<{
    doc_type: string | null;
    invoice_number: string | null;
    invoice_date: string | null;
    environment: string | null;
  }>(
    (from, to) =>
      supabase
        .from("oroeco_sdi_documents")
        .select("doc_type, invoice_number, invoice_date, environment")
        .eq("direction", "outbound")
        .eq("environment", "prod")
        .gte("invoice_date", startDate)
        .lte("invoice_date", endDate)
        .order("invoice_date", { ascending: true })
        .range(from, to),
    { label: "computeNextInvoiceNumbers" },
  );

  let maxActive = 0;
  let lastActiveNumber: string | null = null;
  let maxRc = 0;
  let lastRcNumber: string | null = null;

  for (const row of data || []) {
    const td = String(row.doc_type || "").toUpperCase();
    const num = String(row.invoice_number || "").trim();
    if (!num) continue;

    if (["TD16", "TD17", "TD18", "TD19"].includes(td)) {
      const rcMatch = /^(\d+)\s*\/\s*RC$/i.exec(num);
      if (rcMatch) {
        const val = Number.parseInt(rcMatch[1], 10);
        if (val > maxRc) {
          maxRc = val;
          lastRcNumber = num;
        }
      }
    } else if (td === "TD01" || td === "TD24") {
      const intMatch = /^(\d+)$/.exec(num);
      if (intMatch) {
        const val = Number.parseInt(intMatch[1], 10);
        if (val > maxActive) {
          maxActive = val;
          lastActiveNumber = num;
        }
      }
    }
  }

  return {
    year,
    nextActiveNumber: String(maxActive + 1),
    lastActiveNumber,
    nextRcNumber: `${maxRc + 1}/RC`,
    lastRcNumber,
  };
}

/**
 * Inserisce o aggiorna su `oroeco_sdi_documents` un evento/documento proveniente da
 * webhook v2 o sincronizzazione `GET /fatture`, propagando lo stato anche su `oroeco_sales`.
 */
export async function upsertSdiUpdateRecord(
  supabase: ReturnType<typeof getServiceSupabase>,
  item: FatturaAggiornamentoItem,
  environment: SdiEnvironment,
) {
  const direction = Number(item.ricezione) === 1 ? "inbound" : "outbound";
  const xml = asCleanString(item.sdi_fattura_xml);
  const parsedXml = xml && xml.includes("<") ? parseFatturaPaXml(xml) : null;

  const doc = item.dati_documento?.documento ?? {};
  const xmlDocType = xml ? extractXmlTag(extractXmlBlock(xml, "DatiGeneraliDocumento") || xml, "TipoDocumento") : null;
  const docType = (xmlDocType || asCleanString(doc.TipoDocumento) || asCleanString(doc.tipo) || "TD01").toUpperCase();
  const isSelfInvoice = ["TD16", "TD17", "TD18", "TD19"].includes(docType);

  const cedenteBlock = xml ? extractXmlBlock(xml, "CedentePrestatore") : "";
  const cessionarioBlock = xml ? extractXmlBlock(xml, "CessionarioCommittente") : "";
  const collegatiBlock = xml ? extractXmlBlock(xml, "DatiFattureCollegate") : "";

  // Per inbound e autofatture TD16/TD17/TD18/TD19 la controparte è il CedentePrestatore (fornitore estero/italiano)
  const useCedente = direction === "inbound" || isSelfInvoice;
  const counterparty = useCedente
    ? item.dati_documento?.mittente ?? {}
    : item.dati_documento?.destinatario ?? {};
  const partyXmlBlock = useCedente ? cedenteBlock : cessionarioBlock;

  const xmlPartyName = partyXmlBlock
    ? extractXmlTag(partyXmlBlock, "Denominazione") ||
      [extractXmlTag(partyXmlBlock, "Nome"), extractXmlTag(partyXmlBlock, "Cognome")].filter(Boolean).join(" ") ||
      null
    : null;
  const xmlPartyVat = partyXmlBlock
    ? extractXmlTag(partyXmlBlock, "IdCodice") || extractXmlTag(partyXmlBlock, "CodiceFiscale")
    : null;
  const xmlPartyCountry = partyXmlBlock
    ? extractXmlTag(partyXmlBlock, "Nazione") || extractXmlTag(partyXmlBlock, "IdPaese")
    : null;

  const counterpartyName =
    asCleanString(counterparty.Denominazione) ||
    [asCleanString(counterparty.Nome), asCleanString(counterparty.Cognome)]
      .filter(Boolean)
      .join(" ") ||
    xmlPartyName ||
    (direction === "inbound" ? parsedXml?.supplierName ?? null : null);

  const counterpartyVat =
    asCleanString(counterparty.PartitaIVA) ||
    asCleanString(counterparty.CodiceFiscale) ||
    xmlPartyVat ||
    (direction === "inbound" ? parsedXml?.supplierVat ?? null : null);

  const counterpartyCountry = (
    asCleanString(counterparty.Nazione) ||
    xmlPartyCountry ||
    "IT"
  ).toUpperCase();

  const invoiceNumber =
    asCleanString(doc.Numero) ||
    (xml ? extractXmlTag(extractXmlBlock(xml, "DatiGeneraliDocumento") || xml, "Numero") : null) ||
    (direction === "inbound" ? parsedXml?.invoiceNumber ?? null : null);
  const invoiceDate =
    normalizeIsoDate(asCleanString(doc.Data)) ||
    normalizeIsoDate(xml ? extractXmlTag(extractXmlBlock(xml, "DatiGeneraliDocumento") || xml, "Data") : null) ||
    normalizeIsoDate(parsedXml?.invoiceDate ?? null);

  const linkedDocNumber = collegatiBlock ? extractXmlTag(collegatiBlock, "IdDocumento") : null;
  const linkedDocDate = normalizeIsoDate(collegatiBlock ? extractXmlTag(collegatiBlock, "Data") : null);

  const rawTotal = doc.ImportoTotaleDocumento ?? parsedXml?.totalAmount ?? null;
  const totalAmountNum = rawTotal !== null ? Number(rawTotal) : null;
  const totalAmount =
    totalAmountNum !== null && Number.isFinite(totalAmountNum)
      ? Number(totalAmountNum.toFixed(2))
      : null;

  const sdiStatus = asCleanString(item.sdi_stato)?.toUpperCase() || "PREN";
  const sdiIdentificativo =
    item.sdi_identificativo !== undefined && item.sdi_identificativo !== null
      ? String(item.sdi_identificativo)
      : null;

  const row = {
    source: "sdi_api",
    provider_doc_id: Number(item.id),
    direction,
    environment,
    sdi_identificativo: sdiIdentificativo,
    sdi_nome_file: asCleanString(item.sdi_nome_file),
    sdi_status: sdiStatus,
    sdi_message: asCleanString(item.sdi_messaggio),
    doc_type: docType,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    counterparty_name: counterpartyName,
    counterparty_vat: counterpartyVat,
    counterparty_country: counterpartyCountry,
    linked_doc_number: linkedDocNumber,
    linked_doc_date: linkedDocDate,
    total_amount: totalAmount,
    xml_content: xml,
    raw_payload: item as unknown as Record<string, unknown>,
  };

  const { data: upserted, error } = await supabase
    .from("oroeco_sdi_documents")
    .upsert(row, { onConflict: "provider_doc_id" })
    .select("id, provider_doc_id, direction, sdi_status, sdi_identificativo, invoice_number")
    .single();

  if (error) {
    throw error;
  }

  if (direction === "outbound" && !isSelfInvoice) {
    const mappedStatus = mapProviderStatusToSaleStatus(sdiStatus);
    if (sdiIdentificativo) {
      await supabase
        .from("oroeco_sales")
        .update({ sdi_status: mappedStatus })
        .eq("sdi_identifier", sdiIdentificativo);
    } else if (invoiceNumber) {
      await supabase
        .from("oroeco_sales")
        .update({ sdi_status: mappedStatus })
        .eq("sale_number", invoiceNumber);
    }
  }

  return upserted;
}
