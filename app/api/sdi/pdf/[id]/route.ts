import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { fetchFatturaPdf } from "@/lib/sdiProvider";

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
  const providerDocId = Number.parseInt(id, 10);
  if (!Number.isInteger(providerDocId) || providerDocId <= 0) {
    return NextResponse.json({ ok: false, error: "ID documento SDI non valido" }, { status: 400 });
  }

  const pdfRes = await fetchFatturaPdf(providerDocId);
  if (!pdfRes.ok || !pdfRes.buffer) {
    return NextResponse.json(
      { ok: false, error: pdfRes.error || "PDF non disponibile" },
      { status: 502 },
    );
  }

  return new NextResponse(pdfRes.buffer, {
    status: 200,
    headers: {
      "Content-Type": pdfRes.contentType || "application/pdf",
      "Content-Disposition": `inline; filename="fattura-sdi-${providerDocId}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
