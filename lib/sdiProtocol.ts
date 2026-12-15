/**
 * ORO&CO — Modulo Fatturazione Elettronica SDI 1-Click (FatturaPA v1.2)
 *
 * Generatore e validatore conforme agli standard Agenzia delle Entrate (AdE) per:
 * - Fattura B2C (Consumatore finale / Privato): CF 16 caratteri, SDI '0000000'
 * - Fattura B2B (Azienda / Professionista): P.IVA 11 cifre, Codice SDI 7 caratteri o PEC
 * - Tracciato XML FatturaPA (formato FPR12 / FPA12)
 */

import type {
  CassaTicket,
  SdiCustomerData,
  SdiInvoicePayload,
  SdiValidationErrors,
} from "@/types/cassa";

/** Dati societari cedente/prestatore ORO&CO San Marzano sul Sarno */
export const OROECO_CEDENTE = {
  denominazione: "GIOIELLERIA ORO & CO - DI CALABRESE SPERANZA",
  partitaIva: "02187110651",
  codiceFiscale: "CLBSRN65C43F912T",
  regimeFiscale: "RF01", // Ordinario
  indirizzo: "Via Filippo Turati, 30",
  cap: "84010",
  comune: "San Marzano sul Sarno",
  provincia: "SA",
  nazione: "IT",
  pec: "oroeco@pec.it",
  telefono: "081 5186476",
};

/** Regex di validazione fiscale italiana */
const REGEX_CF_PERSONA =
  /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/i;
const REGEX_PIVA_OR_CF_NUM = /^[0-9]{11}$/;
const REGEX_SDI = /^[A-Z0-9]{7}$/i;
const REGEX_PEC = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REGEX_CAP = /^[0-9]{5}$/;

/**
 * Valida i dati fiscali dell'anagrafica cliente prima dell'emissione della fattura.
 */
export function validateSdiCustomer(customer: SdiCustomerData): {
  isValid: boolean;
  errors: SdiValidationErrors;
} {
  const errors: SdiValidationErrors = {};

  const cleanCF = customer.codiceFiscale.trim().toUpperCase();
  const cleanPIVA = customer.partitaIva.trim();
  const cleanSDI = customer.codiceDestinatario.trim().toUpperCase();
  const cleanPEC = customer.pec.trim().toLowerCase();

  // Validazione B2C (Privato)
  if (customer.customerType === "b2c") {
    if (!customer.ragioneSociale.trim()) {
      errors.ragioneSociale = "Nome e Cognome del cliente obbligatori.";
    }

    if (!cleanCF) {
      errors.codiceFiscale = "Codice Fiscale obbligatorio per i privati.";
    } else if (!REGEX_CF_PERSONA.test(cleanCF) && !REGEX_PIVA_OR_CF_NUM.test(cleanCF)) {
      errors.codiceFiscale = "Codice Fiscale non valido (deve essere di 16 caratteri alfanumerici).";
    }

    if (cleanPEC && !REGEX_PEC.test(cleanPEC)) {
      errors.pec = "Indirizzo PEC non valido.";
    }
  }

  // Validazione B2B (Azienda)
  if (customer.customerType === "b2b") {
    if (!customer.ragioneSociale.trim()) {
      errors.ragioneSociale = "Ragione Sociale o Denominazione aziendale obbligatoria.";
    }

    if (!cleanPIVA) {
      errors.partitaIva = "Partita IVA obbligatoria per aziende e professionisti.";
    } else if (!REGEX_PIVA_OR_CF_NUM.test(cleanPIVA)) {
      errors.partitaIva = "Partita IVA non valida (deve essere di esattamente 11 cifre).";
    }

    if (!cleanSDI && !cleanPEC) {
      errors.codiceDestinatario =
        "Inserire il Codice Destinatario SDI (7 caratteri) oppure la PEC aziendale.";
    } else if (cleanSDI && !REGEX_SDI.test(cleanSDI)) {
      errors.codiceDestinatario = "Il Codice SDI deve contenere esattamente 7 caratteri alfanumerici.";
    }

    if (cleanPEC && !REGEX_PEC.test(cleanPEC)) {
      errors.pec = "Indirizzo PEC non valido.";
    }
  }

  // Indirizzo di residenza / sede legale
  if (!customer.indirizzo.trim()) {
    errors.indirizzo = "Indirizzo e numero civico obbligatori.";
  }

  if (!customer.comune.trim()) {
    errors.comune = "Comune di residenza / sede obbligatorio.";
  }

  if (customer.cap && !REGEX_CAP.test(customer.cap.trim())) {
    errors.cap = "CAP non valido (deve contenere 5 cifre numeriche).";
  }

  if (!customer.provincia.trim() || customer.provincia.trim().length !== 2) {
    errors.provincia = "Provincia non valida (sigla di 2 lettere, es. SA, NA, RM).";
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/** Escapa caratteri speciali XML secondo lo standard FatturaPA. */
export function escapeXml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Genera il tracciato XML conforme allo standard ministeriale FatturaPA v1.2 (FPR12).
 */
export function buildFatturaPaXml(
  invoiceNumber: string,
  dateISO: string,
  customer: SdiCustomerData,
  ticket: CassaTicket,
): string {
  const cedente = OROECO_CEDENTE;
  const sdiCode =
    customer.codiceDestinatario.trim() || (customer.customerType === "b2c" ? "0000000" : "0000000");

  // Scorporo IVA 22% per riga affinché SUM(DettaglioLinee.PrezzoTotale) === DatiRiepilogo.ImponibileImporto
  const targetNetCents = Math.max(0, Math.round(ticket.taxBreakdown.taxableBase * 100));
  const totalGross = ticket.items.reduce((sum, it) => sum + Math.max(0, it.lineTotal), 0);
  let allocatedNetCents = 0;

  let lineeXml = "";
  ticket.items.forEach((item, index) => {
    const numLinea = index + 1;
    const desc = escapeXml(item.product.name.trim() || `Articolo ${numLinea}`);
    const qty = Math.max(1, Math.round(item.quantity));

    let lineNetCents = 0;
    if (targetNetCents > 0) {
      if (index === ticket.items.length - 1) {
        lineNetCents = Math.max(0, targetNetCents - allocatedNetCents);
      } else if (totalGross > 0) {
        lineNetCents = Math.round((Math.max(0, item.lineTotal) / totalGross) * targetNetCents);
        allocatedNetCents += lineNetCents;
      }
    }

    const netTotal = lineNetCents / 100;
    const rawUnitNet = netTotal / qty;
    const roundedUnitNet2 = Number(rawUnitNet.toFixed(2));
    const pu =
      Math.round(roundedUnitNet2 * qty * 100) === lineNetCents
        ? roundedUnitNet2.toFixed(2)
        : rawUnitNet.toFixed(4);
    const pt = netTotal.toFixed(2);

    lineeXml += `
      <DettaglioLinee>
        <NumeroLinea>${numLinea}</NumeroLinea>
        <Descrizione>${desc}</Descrizione>
        <Quantita>${qty}.00</Quantita>
        <PrezzoUnitario>${pu}</PrezzoUnitario>
        <PrezzoTotale>${pt}</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>`;
  });

  const safeInvoiceNumber = escapeXml(invoiceNumber);
  const safePec = escapeXml(customer.pec.trim().toLowerCase());
  const safeCustomerAddress = escapeXml(
    (customer.indirizzo + (customer.civico ? " " + customer.civico : "")).trim(),
  );

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>IT</IdPaese>
        <IdCodice>${escapeXml(cedente.partitaIva)}</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>${escapeXml(invoiceNumber.replace(/[^A-Za-z0-9]/g, "").slice(-10))}</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>${escapeXml(sdiCode.toUpperCase())}</CodiceDestinatario>
      ${safePec ? `<PECDestinatario>${safePec}</PECDestinatario>` : ""}
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${escapeXml(cedente.partitaIva)}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${escapeXml(cedente.codiceFiscale)}</CodiceFiscale>
        <Anagrafica>
          <Denominazione>${escapeXml(cedente.denominazione)}</Denominazione>
        </Anagrafica>
        <RegimeFiscale>${escapeXml(cedente.regimeFiscale)}</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${escapeXml(cedente.indirizzo)}</Indirizzo>
        <CAP>${escapeXml(cedente.cap)}</CAP>
        <Comune>${escapeXml(cedente.comune)}</Comune>
        <Provincia>${escapeXml(cedente.provincia)}</Provincia>
        <Nazione>${escapeXml(cedente.nazione)}</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        ${
          customer.partitaIva
            ? `<IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${escapeXml(customer.partitaIva.trim())}</IdCodice>
        </IdFiscaleIVA>`
            : ""
        }
        ${
          customer.codiceFiscale
            ? `<CodiceFiscale>${escapeXml(customer.codiceFiscale.trim().toUpperCase())}</CodiceFiscale>`
            : ""
        }
        <Anagrafica>
          <Denominazione>${escapeXml(customer.ragioneSociale.trim())}</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${safeCustomerAddress}</Indirizzo>
        <CAP>${escapeXml(customer.cap || "84016")}</CAP>
        <Comune>${escapeXml(customer.comune.trim())}</Comune>
        <Provincia>${escapeXml((customer.provincia || "SA").toUpperCase())}</Provincia>
        <Nazione>${escapeXml(customer.nazione || "IT")}</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>${dateISO.slice(0, 10)}</Data>
        <Numero>${safeInvoiceNumber}</Numero>
        <ImportoTotaleDocumento>${ticket.total.toFixed(2)}</ImportoTotaleDocumento>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
      ${lineeXml}
      <DatiRiepilogo>
        <AliquotaIVA>22.00</AliquotaIVA>
        <ImponibileImporto>${ticket.taxBreakdown.taxableBase.toFixed(2)}</ImponibileImporto>
        <Imposta>${ticket.taxBreakdown.vatAmount.toFixed(2)}</Imposta>
        <EsigibilitaIVA>I</EsigibilitaIVA>
      </DatiRiepilogo>
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>${ticket.paymentMethod === "card" ? "MP08" : "MP01"}</ModalitaPagamento>
        <DataScadenzaPagamento>${dateISO.slice(0, 10)}</DataScadenzaPagamento>
        <ImportoPagamento>${ticket.total.toFixed(2)}</ImportoPagamento>
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</p:FatturaElettronica>`;

  return xml.trim();
}

/**
 * Genera l'intero payload della fattura elettronica per l'anteprima e la trasmissione.
 */
export function generateSdiPayload(
  customer: SdiCustomerData,
  ticket: CassaTicket,
  operator: string = ticket.operator,
  customInvoiceNumber?: string,
): SdiInvoicePayload {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const randNum = Math.floor(Math.random() * 899 + 100);
  const cleanCustom = customInvoiceNumber?.trim();
  const invoiceNumber = cleanCustom || `FATT-${year}${month}${day}-${randNum}`;
  const dateISO = now.toISOString();

  const xmlFatturaPA = buildFatturaPaXml(invoiceNumber, dateISO, customer, ticket);

  const summaryLines = ticket.items.map((line, idx) => ({
    numeroLinea: idx + 1,
    descrizione: line.product.name,
    quantita: line.quantity,
    prezzoUnitario: line.unitPrice,
    prezzoTotale: line.lineTotal,
    aliquotaIVA: 22.0,
  }));

  return {
    invoiceNumber,
    date: dateISO,
    customer,
    ticket,
    cedente: OROECO_CEDENTE,
    xmlFatturaPA,
    summaryLines,
    totaleDocumento: ticket.total,
    imponibileTotale: ticket.taxBreakdown.taxableBase,
    impostaTotale: ticket.taxBreakdown.vatAmount,
  };
}

/* ==========================================================================
   AUTOFATTURE & INTEGRAZIONI ESTERE (TD17 / TD18 / TD19 / TD16 — Guida AdE v1.9)
   ========================================================================== */

export type ForeignSelfInvoiceDocType = "TD18" | "TD19" | "TD17" | "TD16";

export interface ForeignSelfInvoiceInput {
  docType: ForeignSelfInvoiceDocType;
  invoiceNumber: string; // es. "41/RC"
  invoiceDate: string; // YYYY-MM-DD (data ricezione UE o effettuazione extra-UE)
  supplierName: string;
  supplierCountry: string; // ISO 3166-1 alpha-2 (es. DE, ES, CH)
  supplierVat: string; // es. 137917938, A46147112, E-113.255.366
  supplierAddress?: string;
  supplierPostalCode?: string;
  supplierCity?: string;
  supplierRegime?: string; // default RF18
  linkedInvoiceNumber: string; // DatiFattureCollegate.IdDocumento
  linkedInvoiceDate: string; // DatiFattureCollegate.Data (YYYY-MM-DD)
  description: string;
  taxableAmount: number; // positivo o negativo (rettifica/nota credito v1.9 con stesso TD)
  vatRate: number; // 22 | 10 | 4 | 0
  natura?: string; // richiesto solo se vatRate === 0 (mai N6.* su TD17/TD18/TD19)
  allowZeroAmount?: boolean;
}

export interface ForeignSelfInvoiceValidation {
  isValid: boolean;
  errors: Record<string, string>;
  warnings: string[];
}

export interface ForeignDeadlineInfo {
  dueDateISO: string;
  ruleLabel: string;
  isOverdue: boolean;
  daysRemaining: number;
}

const EU_COUNTRIES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
  "DE", "GR", "HU", "IE", "LV", "LT", "LU", "MT", "NL", "PL",
  "PT", "RO", "SK", "SI", "ES", "SE",
]);

const ALLOWED_ZERO_VAT_NATURA = new Set(["N2.1", "N2.2", "N3.4", "N3.5", "N3.6", "N4", "N5"]);

export function computeForeignDeadline(
  baseDateISO: string,
  docType: ForeignSelfInvoiceDocType,
  countryCode: string,
  today: Date = new Date(),
): ForeignDeadlineInfo {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((baseDateISO || "").trim());
  const baseDate = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  const country = (countryCode || "").trim().toUpperCase();
  const isEu = EU_COUNTRIES.has(country);

  let dueUtc: Date;
  let ruleLabel: string;

  if (!isEu && (docType === "TD17" || docType === "TD19") && country !== "IT") {
    // Extra-UE servizi non generici / beni già in Italia ex art. 17 c.2: riferimento prudenziale 12 gg vs 15 mese succ.
    const day15Next = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() + 1, 15));
    dueUtc = day15Next;
    ruleLabel =
      "Operazione extra-UE: trasmettere entro 12 gg dall'effettuazione (o entro il 15 del mese successivo per servizi generici art. 7-ter).";
  } else {
    dueUtc = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() + 1, 15));
    ruleLabel = "Scadenza legale AdE: entro il 15 del mese successivo alla ricezione/effettuazione.";
  }

  const todayStart = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const daysRemaining = Math.round((dueUtc.getTime() - todayStart) / 86400000);
  const dueDateISO = dueUtc.toISOString().slice(0, 10);

  return {
    dueDateISO,
    ruleLabel,
    isOverdue: daysRemaining < 0,
    daysRemaining,
  };
}

export function validateForeignSelfInvoice(
  input: ForeignSelfInvoiceInput,
): ForeignSelfInvoiceValidation {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];

  const country = (input.supplierCountry || "").trim().toUpperCase();
  const vat = (input.supplierVat || "").trim().toUpperCase();
  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;

  if (!["TD18", "TD19", "TD17", "TD16"].includes(input.docType)) {
    errors.docType = "Tipo documento SDI non valido.";
  }

  if (!input.invoiceNumber?.trim()) {
    errors.invoiceNumber = "Numero autofattura obbligatorio (es. 41/RC).";
  }

  if (!isoDateRe.test((input.invoiceDate || "").trim())) {
    errors.invoiceDate = "Data autofattura non valida (formato YYYY-MM-DD).";
  }

  if (!input.supplierName?.trim()) {
    errors.supplierName = "Denominazione fornitore estero obbligatoria.";
  }

  if (!/^[A-Z]{2}$/.test(country)) {
    errors.supplierCountry = "Codice Paese ISO 2 lettere obbligatorio (es. DE, ES, CH).";
  } else if (input.docType !== "TD16" && country === "IT") {
    errors.supplierCountry =
      "Errore SDI 00473: per TD17/TD18/TD19 il Paese del cedente non può essere IT (usare TD16 per reverse charge interno).";
  }

  if (input.docType !== "TD16" && EU_COUNTRIES.has(country) && !vat) {
    errors.supplierVat = `Partita IVA comunitaria obbligatoria per fornitori UE (${country}).`;
  }

  if (!input.linkedInvoiceNumber?.trim()) {
    errors.linkedInvoiceNumber =
      "Numero fattura originale del fornitore estero obbligatorio (<DatiFattureCollegate>).";
  }

  if (!isoDateRe.test((input.linkedInvoiceDate || "").trim())) {
    errors.linkedInvoiceDate =
      "Data fattura originale del fornitore estero obbligatoria (YYYY-MM-DD).";
  }

  if (!input.description?.trim()) {
    errors.description = "Descrizione beni o servizi obbligatoria.";
  }

  if (!Number.isFinite(input.taxableAmount)) {
    errors.taxableAmount = "Imponibile non valido.";
  } else if (input.taxableAmount === 0 && !input.allowZeroAmount) {
    errors.taxableAmount = "L'imponibile non può essere zero (spunta 'Importo zero' solo per campioni/omaggi già documentati).";
  } else if (input.taxableAmount < 0) {
    warnings.push(
      `Nota di variazione/storno con importo negativo (Guida AdE v1.9): mantiene lo stesso TipoDocumento ${input.docType}, mai TD04.`,
    );
  }

  if (!Number.isFinite(input.vatRate) || input.vatRate < 0 || input.vatRate > 100) {
    errors.vatRate = "Aliquota IVA non valida.";
  } else if (input.vatRate === 0) {
    const nat = (input.natura || "").trim().toUpperCase();
    if (input.docType !== "TD16" && nat.startsWith("N6")) {
      errors.natura =
        "Su TD17/TD18/TD19 NON va usato il codice Natura N6.*: applicare l'aliquota IVA italiana (es. 22%) oppure N2/N3/N4 in caso di esenzione/non imponibilità.";
    } else if (!ALLOWED_ZERO_VAT_NATURA.has(nat)) {
      errors.natura = "Con Aliquota IVA 0% indicare un codice Natura valido (es. N3.4, N3.6, N4).";
    }
  }

  if (input.docType === "TD18" && country && !EU_COUNTRIES.has(country) && country !== "IT") {
    warnings.push(
      `Il fornitore ha Paese ${country} (extra-UE): per beni già sdoganati in Italia usare TD19; per merci importate con bolla doganale NON va emessa autofattura SDI.`,
    );
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    warnings,
  };
}

export function buildForeignSelfInvoiceXml(
  input: ForeignSelfInvoiceInput,
  hubCode = "5NYCUR5",
): string {
  const cedente = OROECO_CEDENTE; // Oro&Co in autofattura è CessionarioCommittente
  const supCountry = (input.supplierCountry || "DE").trim().toUpperCase();
  const isEu = EU_COUNTRIES.has(supCountry);
  let supVat = (input.supplierVat || "").trim().toUpperCase();
  if (!supVat && !isEu && supCountry !== "IT") {
    supVat = "OO99999999999";
  }
  // Rimuove eventuale prefisso ISO duplicato su Paesi UE (es. DE137917938 -> 137917938)
  if (supCountry !== "CH" && supVat.startsWith(supCountry) && supVat.length > 4) {
    supVat = supVat.slice(supCountry.length);
  }

  const rawCap = (input.supplierPostalCode || "").trim();
  const safeCap = /^[0-9]{5}$/.test(rawCap) ? rawCap : "00000";
  const safeAddress = escapeXml((input.supplierAddress || "Estero").trim());
  const safeCity = escapeXml((input.supplierCity || "Estero").trim());
  const safeRegime = escapeXml((input.supplierRegime || "RF18").trim());

  const taxable = Number(input.taxableAmount.toFixed(2));
  const vatRate = Number(input.vatRate.toFixed(2));
  const vatAmount = Number(((taxable * vatRate) / 100).toFixed(2));
  const totalDoc = Number((taxable + vatAmount).toFixed(2));
  const natura = vatRate === 0 ? escapeXml((input.natura || "N3.6").trim().toUpperCase()) : "";

  const cleanProgressivo =
    input.invoiceNumber.replace(/[^A-Za-z0-9]/g, "").slice(-10) || "AF001";
  const safeHub = /^[A-Z0-9]{7}$/i.test(hubCode.trim()) ? hubCode.trim().toUpperCase() : "5NYCUR5";

  return `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>IT</IdPaese>
        <IdCodice>${escapeXml(cedente.partitaIva)}</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>${escapeXml(cleanProgressivo)}</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>${escapeXml(safeHub)}</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>${escapeXml(supCountry)}</IdPaese>
          <IdCodice>${escapeXml(supVat)}</IdCodice>
        </IdFiscaleIVA>
        <Anagrafica>
          <Denominazione>${escapeXml(input.supplierName.trim())}</Denominazione>
        </Anagrafica>
        <RegimeFiscale>${safeRegime}</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${safeAddress}</Indirizzo>
        <CAP>${escapeXml(safeCap)}</CAP>
        <Comune>${safeCity}</Comune>
        <Nazione>${escapeXml(supCountry)}</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${escapeXml(cedente.partitaIva)}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${escapeXml(cedente.codiceFiscale)}</CodiceFiscale>
        <Anagrafica>
          <Denominazione>${escapeXml(cedente.denominazione)}</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${escapeXml(cedente.indirizzo)}</Indirizzo>
        <CAP>${escapeXml(cedente.cap)}</CAP>
        <Comune>${escapeXml(cedente.comune)}</Comune>
        <Provincia>${escapeXml(cedente.provincia)}</Provincia>
        <Nazione>${escapeXml(cedente.nazione)}</Nazione>
      </Sede>
    </CessionarioCommittente>
    <SoggettoEmittente>CC</SoggettoEmittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>${escapeXml(input.docType)}</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>${escapeXml(input.invoiceDate.slice(0, 10))}</Data>
        <Numero>${escapeXml(input.invoiceNumber.trim())}</Numero>
        <ImportoTotaleDocumento>${totalDoc.toFixed(2)}</ImportoTotaleDocumento>
      </DatiGeneraliDocumento>
      <DatiFattureCollegate>
        <IdDocumento>${escapeXml(input.linkedInvoiceNumber.trim())}</IdDocumento>
        <Data>${escapeXml(input.linkedInvoiceDate.slice(0, 10))}</Data>
      </DatiFattureCollegate>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>${escapeXml(input.description.trim())}</Descrizione>
        <Quantita>1.00</Quantita>
        <PrezzoUnitario>${taxable.toFixed(2)}</PrezzoUnitario>
        <PrezzoTotale>${taxable.toFixed(2)}</PrezzoTotale>
        <AliquotaIVA>${vatRate.toFixed(2)}</AliquotaIVA>${natura ? `\n        <Natura>${natura}</Natura>` : ""}
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>${vatRate.toFixed(2)}</AliquotaIVA>${natura ? `\n        <Natura>${natura}</Natura>` : ""}
        <ImponibileImporto>${taxable.toFixed(2)}</ImponibileImporto>
        <Imposta>${vatAmount.toFixed(2)}</Imposta>
        <EsigibilitaIVA>I</EsigibilitaIVA>
      </DatiRiepilogo>
    </DatiBeniServizi>
  </FatturaElettronicaBody>
</p:FatturaElettronica>`.trim();
}
