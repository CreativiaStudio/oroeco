import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import {
  computeNextInvoiceNumbers,
  fetchSdiUpdates,
  getSdiConfigSummary,
  getSdiMode,
  testSdiAuthentication,
  upsertSdiUpdateRecord,
} from "@/lib/sdiProvider";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const DOC_SELECT =
  "id, source, provider_doc_id, direction, environment, sdi_identificativo, sdi_nome_file, sdi_status, sdi_message, doc_type, invoice_number, invoice_date, counterparty_name, counterparty_vat, counterparty_country, linked_doc_number, linked_doc_date, attachment_storage_path, attachment_filename, total_amount, staged_to_inventory, created_at, updated_at";

export async function GET(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  const summary = getSdiConfigSummary();
  const url = new URL(req.url);
  const docId = url.searchParams.get("docId");
  const directionFilter = (url.searchParams.get("direction") || "all").trim().toLowerCase();
  const yearFilter = (url.searchParams.get("year") || "all").trim();
  const searchFilter = (url.searchParams.get("search") || "").trim();
  const envFilter = (url.searchParams.get("env") || "all").trim().toLowerCase();
  const rawLimit = Number.parseInt(url.searchParams.get("limit") || "50", 10);
  const rawOffset = Number.parseInt(url.searchParams.get("offset") || "0", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

  try {
    const supabase = getServiceSupabase();

    if (docId) {
      const { data: doc, error: docErr } = await supabase
        .from("oroeco_sdi_documents")
        .select(`${DOC_SELECT}, xml_content`)
        .eq("id", docId)
        .maybeSingle();

      if (docErr) {
        return NextResponse.json({ ok: false, error: docErr.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, config: summary, document: doc });
    }

    // Filtered list query (avoid loading 200 heavy xml_content blobs unless explicitly viewing 1 doc)
    let listQuery = supabase
      .from("oroeco_sdi_documents")
      .select(DOC_SELECT, { count: "exact" })
      .order("invoice_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (envFilter === "prod" || envFilter === "test") {
      listQuery = listQuery.eq("environment", envFilter);
    }

    if (directionFilter === "inbound") {
      listQuery = listQuery.eq("direction", "inbound");
    } else if (directionFilter === "outbound") {
      listQuery = listQuery.eq("direction", "outbound").not("doc_type", "in", "(TD16,TD17,TD18,TD19)");
    } else if (directionFilter === "self") {
      listQuery = listQuery.in("doc_type", ["TD16", "TD17", "TD18", "TD19"]);
    }

    if (/^\d{4}$/.test(yearFilter)) {
      listQuery = listQuery.gte("invoice_date", `${yearFilter}-01-01`).lte("invoice_date", `${yearFilter}-12-31`);
    }

    if (searchFilter) {
      const escaped = searchFilter.replace(/[%_,]/g, "").trim();
      if (escaped) {
        listQuery = listQuery.or(
          `counterparty_name.ilike.%${escaped}%,counterparty_vat.ilike.%${escaped}%,invoice_number.ilike.%${escaped}%,linked_doc_number.ilike.%${escaped}%`,
        );
      }
    }

    const [
      listRes,
      nextNumbers,
      archivesRes,
      cAll,
      cInbound,
      cSelf,
      cOutboundActive,
    ] = await Promise.all([
      listQuery,
      computeNextInvoiceNumbers(supabase, new Date().getFullYear()),
      supabase.from("oroeco_fiscal_archives").select("*").order("category").order("year_label", { ascending: false }),
      supabase.from("oroeco_sdi_documents").select("id", { count: "exact", head: true }),
      supabase.from("oroeco_sdi_documents").select("id", { count: "exact", head: true }).eq("direction", "inbound"),
      supabase
        .from("oroeco_sdi_documents")
        .select("id", { count: "exact", head: true })
        .in("doc_type", ["TD16", "TD17", "TD18", "TD19"]),
      supabase
        .from("oroeco_sdi_documents")
        .select("id", { count: "exact", head: true })
        .eq("direction", "outbound")
        .not("doc_type", "in", "(TD16,TD17,TD18,TD19)"),
    ]);

    if (listRes.error) {
      return NextResponse.json({
        ok: true,
        config: summary,
        documents: [],
        nextNumbers,
        warning: listRes.error.message,
      });
    }

    return NextResponse.json({
      ok: true,
      config: summary,
      documents: listRes.data || [],
      totalMatched: listRes.count ?? (listRes.data || []).length,
      limit,
      offset,
      nextNumbers,
      stats: {
        totalAll: cAll.count ?? 0,
        totalInbound: cInbound.count ?? 0,
        totalSelfInvoices: cSelf.count ?? 0,
        totalOutbound: cOutboundActive.count ?? 0,
      },
      archives: archivesRes.data || [],
    });
  } catch (err) {
    return NextResponse.json({
      ok: true,
      config: summary,
      documents: [],
      warning: err instanceof Error ? err.message : "Errore lettura stato SDI",
    });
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

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Body JSON non valido" }, { status: 400 });
  }

  const action = String(body.action || "").trim();

  if (action === "test_auth") {
    const authRes = await testSdiAuthentication();
    if (!authRes.ok) {
      return NextResponse.json(
        { ok: false, mode: authRes.mode, error: authRes.error },
        { status: 502 },
      );
    }
    return NextResponse.json({
      ok: true,
      mode: authRes.mode,
      tokenExpires: authRes.tokenExpires ?? null,
    });
  }

  if (action === "sync") {
    const mode = getSdiMode();
    const updates = await fetchSdiUpdates({ per_page: 50 }, mode);
    if (!updates.ok || !updates.items) {
      return NextResponse.json(
        { ok: false, mode, error: updates.error || "Impossibile sincronizzare documenti SDI" },
        { status: 502 },
      );
    }

    const supabase = getServiceSupabase();
    let syncedCount = 0;
    for (const item of updates.items) {
      await upsertSdiUpdateRecord(supabase, item, mode);
      syncedCount += 1;
    }

    await supabase.from("oroeco_audit_log").insert({
      category: "SDI",
      action: "SDI_SYNC_COMPLETED",
      operator: session.operator,
      details: { mode, syncedCount },
    });

    return NextResponse.json({ ok: true, mode, syncedCount });
  }

  return NextResponse.json({ ok: false, error: "Azione non supportata" }, { status: 400 });
}
