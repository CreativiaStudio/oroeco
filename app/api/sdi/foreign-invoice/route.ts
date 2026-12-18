import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import {
  buildForeignSelfInvoiceXml,
  type ForeignSelfInvoiceDocType,
  type ForeignSelfInvoiceInput,
  validateForeignSelfInvoice,
} from "@/lib/sdiProtocol";
import {
  FISCAL_ARCHIVE_BUCKET,
  getSdiConfigSummary,
  getSdiMode,
  sendFatturaXml,
} from "@/lib/sdiProvider";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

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
    return NextResponse.json({ ok: false, error: "Payload JSON non valido" }, { status: 400 });
  }

  const input: ForeignSelfInvoiceInput = {
    docType: String(body.docType || "TD18").trim().toUpperCase() as ForeignSelfInvoiceDocType,
    invoiceNumber: String(body.invoiceNumber || "").trim(),
    invoiceDate: String(body.invoiceDate || new Date().toISOString().slice(0, 10)).trim(),
    supplierName: String(body.supplierName || "").trim(),
    supplierCountry: String(body.supplierCountry || "").trim().toUpperCase(),
    supplierVat: String(body.supplierVat || "").trim().toUpperCase(),
    supplierAddress: typeof body.supplierAddress === "string" ? body.supplierAddress : undefined,
    supplierPostalCode:
      typeof body.supplierPostalCode === "string" ? body.supplierPostalCode : undefined,
    supplierCity: typeof body.supplierCity === "string" ? body.supplierCity : undefined,
    supplierRegime: typeof body.supplierRegime === "string" ? body.supplierRegime : "RF18",
    linkedInvoiceNumber: String(body.linkedInvoiceNumber || "").trim(),
    linkedInvoiceDate: String(body.linkedInvoiceDate || "").trim(),
    description: String(body.description || "Beni").trim(),
    taxableAmount: Number(body.taxableAmount),
    vatRate: Number(body.vatRate ?? 22),
    natura: typeof body.natura === "string" ? body.natura.trim().toUpperCase() : undefined,
    allowZeroAmount: Boolean(body.allowZeroAmount),
    causale: typeof body.causale === "string" && body.causale.trim() ? body.causale.trim() : undefined,
  };

  const validation = validateForeignSelfInvoice(input);
  if (!validation.isValid) {
    return NextResponse.json(
      { ok: false, error: Object.values(validation.errors)[0], errors: validation.errors },
      { status: 400 },
    );
  }

  const supabase = getServiceSupabase();

  // Upload opzionale PDF fornitore estero sul bucket privato oroeco-fiscal-archive
  let attachmentStoragePath: string | null = null;
  let attachmentFilename: string | null = null;
  if (typeof body.attachmentBase64 === "string" && body.attachmentBase64.trim()) {
    const rawB64 = body.attachmentBase64.replace(/^data:[^;]+;base64,/i, "").trim();
    const buf = Buffer.from(rawB64, "base64");
    if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Allegato fornitore troppo grande (massimo 15 MB)." },
        { status: 400 },
      );
    }
    const rawName = String(body.attachmentFilename || "fattura-estera.pdf").trim();
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "fattura-estera.pdf";
    const year = input.invoiceDate.slice(0, 4);
    const safeNum = input.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
    attachmentFilename = safeName;
    attachmentStoragePath = `foreign-pdfs/${year}/${safeNum}_${Date.now()}_${safeName}`;

    const { error: stErr } = await supabase.storage
      .from(FISCAL_ARCHIVE_BUCKET)
      .upload(attachmentStoragePath, buf, {
        contentType: "application/pdf",
        upsert: false,
      });
    if (stErr) {
      return NextResponse.json(
        { ok: false, error: `Errore archiviazione PDF fornitore: ${stErr.message}` },
        { status: 500 },
      );
    }

    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    await supabase.from("oroeco_fiscal_archives").insert({
      category: "foreign_pdf",
      title: `${input.docType} ${input.invoiceNumber} — ${input.supplierName} (PDF fornitore ${input.linkedInvoiceNumber})`,
      storage_path: attachmentStoragePath,
      filename: attachmentFilename,
      mime_type: "application/pdf",
      size_bytes: buf.byteLength,
      item_count: 1,
      year_label: year,
      sha256,
    });
  }

  const config = getSdiConfigSummary();
  const xml = buildForeignSelfInvoiceXml(input, config.codiceDestinatario);
  const mode = getSdiMode();
  const providerRes = await sendFatturaXml(xml, mode);

  if (!providerRes.ok || !providerRes.data) {
    return NextResponse.json(
      {
        ok: false,
        mode,
        error: providerRes.error || "Errore trasmissione autofattura verso Fattura Elettronica API.",
      },
      { status: 502 },
    );
  }

  const pData = providerRes.data;
  const taxable = Number(input.taxableAmount.toFixed(2));
  const vat = Number(((taxable * input.vatRate) / 100).toFixed(2));
  const totalAmount = Number((taxable + vat).toFixed(2));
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
        doc_type: input.docType,
        invoice_number: input.invoiceNumber,
        invoice_date: input.invoiceDate.slice(0, 10),
        counterparty_name: input.supplierName,
        counterparty_vat: input.supplierVat || "OO99999999999",
        counterparty_country: input.supplierCountry,
        linked_doc_number: input.linkedInvoiceNumber,
        linked_doc_date: input.linkedInvoiceDate.slice(0, 10),
        attachment_storage_path: attachmentStoragePath,
        attachment_filename: attachmentFilename,
        total_amount: totalAmount,
        xml_content: pData.sdi_fattura || xml,
        raw_payload: pData as unknown as Record<string, unknown>,
      },
      { onConflict: "provider_doc_id" },
    )
    .select("*")
    .single();

  if (dbErr) {
    console.error("[API SDI Foreign Invoice] Errore salvataggio DB:", dbErr);
  }

  await supabase.from("oroeco_audit_log").insert({
    category: "SDI",
    action: "SDI_FOREIGN_INVOICE_SENT",
    operator: session.operator,
    details: {
      mode,
      docType: input.docType,
      invoiceNumber: input.invoiceNumber,
      linkedInvoiceNumber: input.linkedInvoiceNumber,
      supplierName: input.supplierName,
      supplierCountry: input.supplierCountry,
      totalAmount,
      providerDocId: pData.id,
      sdiIdentificativo,
    },
  });

  return NextResponse.json({
    ok: true,
    mode,
    document: docRow ?? null,
    providerResponse: pData,
    warnings: validation.warnings,
  });
}
