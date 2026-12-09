import { NextResponse } from "next/server";
import { timingSafeStringEqual } from "@/lib/adminAuth";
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

    const durationMs = Date.now() - startTime;
    return NextResponse.json(
      {
        success: true,
        status: "healthy",
        timestamp: new Date().toISOString(),
        durationMs,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[Supabase KeepAlive] Eccezione:", err);
    return NextResponse.json({ success: false, status: "error" }, { status: 500 });
  }
}
