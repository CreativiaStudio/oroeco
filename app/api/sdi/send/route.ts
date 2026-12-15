import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import {
  getSdiMode,
  mapProviderStatusToSaleStatus,
  sendFatturaJson,
  sendFatturaXml,
} from "@/lib/sdiProvider";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Body JSON non valido" }, { status: 400 });
  }

  const xmlFatturaPA = typeof body.xmlFatturaPA === "string" ? body.xmlFatturaPA.trim() : "";
  const jsonInput =
    body.jsonInput && typeof body.jsonInput === "object" && !Array.isArray(body.jsonInput)
      ? (body.jsonInput as Record<string, unknown>)
      : null;

  if (!xmlFatturaPA && !jsonInput) {
    return NextResponse.json(
      { ok: false, error: "Specificare xmlFatturaPA oppure jsonInput per l'invio SDI." },
      { status: 400 },
    );
  }

  const mode = getSdiMode();
  const providerRes = xmlFatturaPA
    ? await sendFatturaXml(xmlFatturaPA, mode)
    : await sendFatturaJson(jsonInput!, mode);

  if (!providerRes.ok || !providerRes.data) {
    return NextResponse.json(
      {
        ok: false,
        mode,
        error: providerRes.error || "Errore di trasmissione verso Fattura Elettronica API.",
      },
      { status: 502 },
    );
  }

  const pData = providerRes.data;
  const invoiceNumber =
    typeof body.invoiceNumber === "string" && body.invoiceNumber.trim()
      ? body.invoiceNumber.trim()
      : null;
  const docType =
    typeof body.docType === "string" && body.docType.trim() ? body.docType.trim() : "TD01";
  const counterpartyName =
    typeof body.counterpartyName === "string" && body.counterpartyName.trim()
      ? body.counterpartyName.trim()
      : null;
  const counterpartyVat =
    typeof body.counterpartyVat === "string" && body.counterpartyVat.trim()
      ? body.counterpartyVat.trim()
      : null;
  const counterpartyCountry =
    typeof body.counterpartyCountry === "string" && body.counterpartyCountry.trim()
      ? body.counterpartyCountry.trim().toUpperCase()
      : "IT";
  const invoiceDateRaw =
    typeof body.invoiceDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(body.invoiceDate.trim())
      ? body.invoiceDate.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const linkedDocNumber =
    typeof body.linkedDocNumber === "string" && body.linkedDocNumber.trim()
      ? body.linkedDocNumber.trim()
      : null;
  const linkedDocDate =
    typeof body.linkedDocDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(body.linkedDocDate.trim())
      ? body.linkedDocDate.trim().slice(0, 10)
      : null;
  const totalAmountNum = Number(body.totalAmount);
  const totalAmount = Number.isFinite(totalAmountNum) ? Number(totalAmountNum.toFixed(2)) : null;
  const saleId = typeof body.saleId === "string" && body.saleId.trim() ? body.saleId.trim() : null;
  const saleNumber =
    typeof body.saleNumber === "string" && body.saleNumber.trim() ? body.saleNumber.trim() : null;

  const supabase = getServiceSupabase();
  const sdiIdentificativo =
    pData.sdi_identificativo !== null && pData.sdi_identificativo !== undefined
      ? String(pData.sdi_identificativo)
      : null;

  const { data: docRow, error: dbErr } = await supabase
    .from("oroeco_sdi_documents")
    .upsert(
      {
        source: "sdi_api",
        provider_doc_id: pData.id,
        direction: "outbound",
        environment: mode,
        sdi_identificativo: sdiIdentificativo,
        sdi_nome_file: pData.sdi_nome_file || null,
        sdi_status: String(pData.sdi_stato || "INVI").toUpperCase(),
        sdi_message: pData.sdi_messaggio || null,
        doc_type: docType,
        invoice_number: invoiceNumber,
        invoice_date: invoiceDateRaw,
        counterparty_name: counterpartyName,
        counterparty_vat: counterpartyVat,
        counterparty_country: counterpartyCountry,
        linked_doc_number: linkedDocNumber,
        linked_doc_date: linkedDocDate,
        total_amount: totalAmount,
        xml_content: pData.sdi_fattura || xmlFatturaPA || null,
        raw_payload: pData as unknown as Record<string, unknown>,
        sale_id: saleId,
      },
      { onConflict: "provider_doc_id" },
    )
    .select(
      "id, provider_doc_id, direction, environment, sdi_identificativo, sdi_nome_file, sdi_status, sdi_message, invoice_number",
    )
    .single();

  if (dbErr) {
    console.error("[API SDI Send] Errore salvataggio DB:", dbErr);
  }

  const mappedSaleStatus = mapProviderStatusToSaleStatus(pData.sdi_stato);
  if (saleId) {
    await supabase
      .from("oroeco_sales")
      .update({
        sdi_identifier: sdiIdentificativo || invoiceNumber,
        sdi_status: mappedSaleStatus,
      })
      .eq("id", saleId);
  } else if (saleNumber || invoiceNumber) {
    await supabase
      .from("oroeco_sales")
      .update({
        sdi_identifier: sdiIdentificativo || invoiceNumber,
        sdi_status: mappedSaleStatus,
      })
      .eq("sale_number", saleNumber || invoiceNumber);
  }

  await supabase.from("oroeco_audit_log").insert({
    category: "SDI",
    action: "SDI_INVOICE_SENT",
    operator: session.operator,
    details: {
      mode,
      providerDocId: pData.id,
      sdiIdentificativo,
      sdiStato: pData.sdi_stato,
      invoiceNumber,
      counterpartyName,
      totalAmount,
    },
  });

  return NextResponse.json({
    ok: true,
    mode,
    document: docRow ?? null,
    providerResponse: pData,
  });
}
