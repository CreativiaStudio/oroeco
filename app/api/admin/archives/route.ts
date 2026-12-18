import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import {
  COLD_ARCHIVE_RETENTION_DAYS,
  decryptArchivePayload,
  getColdArchiveStatus,
  RAW_ANALYTICS_RETENTION_DAYS,
  runColdArchiveCycle,
} from "@/lib/coldArchive";
import { getObjectBufferFromR2 } from "@/lib/r2";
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

  try {
    const supabase = getServiceSupabase();
    const url = new URL(req.url);
    const downloadId = url.searchParams.get("download");
    const viewId = url.searchParams.get("view");
    const targetId = downloadId || viewId;

    if (targetId) {
      const { data: rec, error: recErr } = await supabase
        .from("oroeco_cold_archives")
        .select("*")
        .eq("id", targetId)
        .maybeSingle();

      if (recErr || !rec) {
        return NextResponse.json(
          { ok: false, error: "Archivio non trovato." },
          { status: 404 },
        );
      }

      const encryptedBuf = await getObjectBufferFromR2(rec.r2_key);
      if (!encryptedBuf) {
        return NextResponse.json(
          { ok: false, error: "Oggetto archivio non trovato su Cloudflare R2." },
          { status: 404 },
        );
      }

      const decrypted = decryptArchivePayload(encryptedBuf);
      if (viewId) {
        return NextResponse.json(
          { ok: true, archive: rec, data: decrypted },
          { headers: { "Cache-Control": "no-store" } },
        );
      }

      const safeName = `oroeco-${rec.dataset}-${rec.period_key}.json`;
      return new NextResponse(JSON.stringify(decrypted, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const status = await getColdArchiveStatus(supabase);
    return NextResponse.json(
      { ok: true, ...status },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Errore lettura stato archivio freddo R2",
      },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  let body: { action?: string } = {};
  try {
    body = (await req.json()) as { action?: string };
  } catch {
    body = {};
  }

  const action = String(body.action || "run_now").trim();
  if (action !== "run_now" && action !== "snapshot_current") {
    return NextResponse.json({ ok: false, error: "Azione non valida" }, { status: 400 });
  }

  try {
    const supabase = getServiceSupabase();
    let rolledUp: unknown = null;

    if (action === "run_now") {
      const { data: rollupData, error: rollupErr } = await supabase.rpc(
        "oroeco_rollup_and_prune_analytics",
        { p_keep_days: RAW_ANALYTICS_RETENTION_DAYS },
      );
      if (rollupErr) {
        console.warn("[Admin Archives] Avviso rollup analytics:", rollupErr.message);
      } else {
        rolledUp = rollupData;
      }
    }

    const result = await runColdArchiveCycle({
      retentionDays: COLD_ARCHIVE_RETENTION_DAYS,
      snapshotCurrent: action === "snapshot_current",
    });

    await supabase.from("oroeco_audit_log").insert({
      category: "SYSTEM",
      action: action === "snapshot_current" ? "COLD_ARCHIVE_SNAPSHOT" : "COLD_ARCHIVE_ROTATION",
      operator: session.operator,
      details: result,
    });

    const status = await getColdArchiveStatus(supabase);
    return NextResponse.json({
      ok: true,
      action,
      rolledUp,
      result,
      ...status,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Errore esecuzione archiviazione R2",
      },
      { status: 500 },
    );
  }
}
