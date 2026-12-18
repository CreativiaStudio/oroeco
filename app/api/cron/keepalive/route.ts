import { NextResponse } from "next/server";
import { timingSafeStringEqual } from "@/lib/adminAuth";
import {
  COLD_ARCHIVE_RETENTION_DAYS,
  RAW_ANALYTICS_RETENTION_DAYS,
  runColdArchiveCycle,
} from "@/lib/coldArchive";
import { getServiceSupabase } from "@/lib/supabase";

/**
 * Endpoint Keep-Alive per Supabase.
 * Protetto opzionalmente da `CRON_SECRET` (header `Authorization: Bearer <secret>`) e senza leak interni.
 */
export async function GET(req: Request) {
  const expectedSecret = (process.env.CRON_SECRET || "").trim();
  if (expectedSecret) {
    const authHeader = (req.headers.get("authorization") || "").trim();
    const token = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!token || !(await timingSafeStringEqual(token, expectedSecret))) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  const startTime = Date.now();
  try {
    const supabase = getServiceSupabase();
    const { error } = await supabase
      .from("oroeco_products")
      .select("id", { count: "exact", head: true });

    if (error) {
      console.error("[Supabase KeepAlive] Errore query:", error);
      return NextResponse.json({ success: false, status: "error" }, { status: 500 });
    }

    // 1. Rotazione lossless notturna analytics: aggrega giorni conclusi e pota eventi raw > 14 giorni
    let rolledUp: unknown = null;
    try {
      const { data: rollupData, error: rollupErr } = await supabase.rpc(
        "oroeco_rollup_and_prune_analytics",
        { p_keep_days: RAW_ANALYTICS_RETENTION_DAYS },
      );
      if (rollupErr) {
        console.warn("[Supabase KeepAlive] Avviso rollup analytics:", rollupErr.message);
      } else {
        rolledUp = rollupData;
      }
    } catch (rollupEx) {
      console.warn(
        "[Supabase KeepAlive] Eccezione rollup analytics:",
        rollupEx instanceof Error ? rollupEx.message : rollupEx,
      );
    }

    // 2. Cristallizzazione notturna su Cloudflare R2 (> 90 giorni) + potatura sicura Supabase
    let coldArchived: unknown = null;
    try {
      coldArchived = await runColdArchiveCycle({ retentionDays: COLD_ARCHIVE_RETENTION_DAYS });
    } catch (coldEx) {
      console.warn(
        "[Supabase KeepAlive] Avviso archivio freddo R2:",
        coldEx instanceof Error ? coldEx.message : coldEx,
      );
    }

    const durationMs = Date.now() - startTime;
    return NextResponse.json(
      {
        success: true,
        status: "healthy",
        timestamp: new Date().toISOString(),
        durationMs,
        rolledUp,
        coldArchived,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[Supabase KeepAlive] Eccezione:", err);
    return NextResponse.json({ success: false, status: "error" }, { status: 500 });
  }
}
