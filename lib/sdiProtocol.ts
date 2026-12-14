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
): SdiInvoicePayload {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const randNum = Math.floor(Math.random() * 899 + 100);
  const invoiceNumber = `FATT-${year}${month}${day}-${randNum}`;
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
