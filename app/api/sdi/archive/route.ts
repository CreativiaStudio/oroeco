import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { FISCAL_ARCHIVE_BUCKET } from "@/lib/sdiProvider";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  const url = new URL(req.url);
  const storagePath = (url.searchParams.get("path") || "").trim();
  const inline = url.searchParams.get("inline") === "1";

  if (!storagePath || storagePath.includes("..") || storagePath.startsWith("/")) {
    return NextResponse.json({ ok: false, error: "Percorso archivio non valido." }, { status: 400 });
  }

  const supabase = getServiceSupabase();

  // Consenti solo path presenti in oroeco_fiscal_archives o negli allegati di oroeco_sdi_documents
  const [{ data: arc }, { data: docAtt }] = await Promise.all([
    supabase
      .from("oroeco_fiscal_archives")
      .select("filename, mime_type")
      .eq("storage_path", storagePath)
      .maybeSingle(),
    supabase
      .from("oroeco_sdi_documents")
      .select("attachment_filename")
      .eq("attachment_storage_path", storagePath)
      .maybeSingle(),
  ]);

  if (!arc && !docAtt) {
    return NextResponse.json({ ok: false, error: "File archivio non trovato." }, { status: 404 });
  }

  const { data: blob, error: dlErr } = await supabase.storage
    .from(FISCAL_ARCHIVE_BUCKET)
    .download(storagePath);

  if (dlErr || !blob) {
    return NextResponse.json(
      { ok: false, error: dlErr?.message || "Errore download da archivio privato." },
      { status: 502 },
    );
  }

  const filename = (arc?.filename || docAtt?.attachment_filename || "documento.bin").replace(
    /[^a-zA-Z0-9._-]/g,
    "_",
  );
  const mimeType = arc?.mime_type || "application/pdf";
  const arrBuf = await blob.arrayBuffer();

  return new NextResponse(arrBuf, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
