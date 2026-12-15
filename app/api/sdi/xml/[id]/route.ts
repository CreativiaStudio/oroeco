import JSZip from "jszip";
import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { FISCAL_ARCHIVE_BUCKET } from "@/lib/sdiProvider";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  const { id } = await params;
  if (!id || id.length < 8) {
    return NextResponse.json({ ok: false, error: "ID documento non valido" }, { status: 400 });
  }

  const url = new URL(req.url);
  const asDownload = url.searchParams.get("download") === "1";
  const asJson = url.searchParams.get("json") === "1";

  const supabase = getServiceSupabase();
  const { data: doc, error } = await supabase
    .from("oroeco_sdi_documents")
    .select("id, sdi_nome_file, invoice_number, xml_content, raw_payload")
    .eq("id", id)
    .maybeSingle();

  if (error || !doc) {
    return NextResponse.json({ ok: false, error: "Documento non trovato." }, { status: 404 });
  }

  let xmlText = typeof doc.xml_content === "string" && doc.xml_content.trim() ? doc.xml_content : "";

  if (!xmlText && doc.raw_payload && typeof doc.raw_payload === "object") {
    const raw = doc.raw_payload as { archive_zip?: unknown; zip_entry?: unknown };
    const archiveZip = typeof raw.archive_zip === "string" ? raw.archive_zip : "";
    const zipEntry = typeof raw.zip_entry === "string" ? raw.zip_entry : "";

    if (archiveZip && zipEntry) {
      const { data: blob, error: dlErr } = await supabase.storage
        .from(FISCAL_ARCHIVE_BUCKET)
        .download(archiveZip);

      if (dlErr || !blob) {
        return NextResponse.json(
          { ok: false, error: `Impossibile recuperare archivio ZIP (${archiveZip}).` },
          { status: 502 },
        );
      }

      const zipBuf = Buffer.from(await blob.arrayBuffer());
      const zip = await JSZip.loadAsync(zipBuf);
      const entry = zip.file(zipEntry);
      if (!entry) {
        return NextResponse.json(
          { ok: false, error: `Voce ${zipEntry} non trovata nell'archivio ${archiveZip}.` },
          { status: 404 },
        );
      }
      xmlText = await entry.async("string");
    }
  }

  if (!xmlText) {
    return NextResponse.json({ ok: false, error: "Contenuto XML non disponibile." }, { status: 404 });
  }

  const filename =
    (doc.sdi_nome_file || `fattura-${doc.invoice_number || doc.id}.xml`).replace(/[^a-zA-Z0-9._-]/g, "_");

  if (asJson) {
    return NextResponse.json({ ok: true, id: doc.id, filename, xml: xmlText });
  }

  return new NextResponse(xmlText, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `${asDownload ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
