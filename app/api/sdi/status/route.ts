import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import {
  fetchSdiUpdates,
  getSdiConfigSummary,
  getSdiMode,
  testSdiAuthentication,
  upsertSdiUpdateRecord,
} from "@/lib/sdiProvider";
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

  const summary = getSdiConfigSummary();
  const url = new URL(req.url);
  const docId = url.searchParams.get("docId");

  try {
    const supabase = getServiceSupabase();

    if (docId) {
      const { data: doc, error: docErr } = await supabase
        .from("oroeco_sdi_documents")
        .select(
          "id, provider_doc_id, direction, environment, sdi_identificativo, sdi_nome_file, sdi_status, sdi_message, doc_type, invoice_number, invoice_date, counterparty_name, counterparty_vat, total_amount, xml_content, staged_to_inventory, created_at, updated_at",
        )
        .eq("id", docId)
        .maybeSingle();

      if (docErr) {
        return NextResponse.json({ ok: false, error: docErr.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, config: summary, document: doc });
    }

    const { data, error } = await supabase
      .from("oroeco_sdi_documents")
      .select(
        "id, provider_doc_id, direction, environment, sdi_identificativo, sdi_nome_file, sdi_status, sdi_message, doc_type, invoice_number, invoice_date, counterparty_name, counterparty_vat, total_amount, staged_to_inventory, created_at, updated_at",
      )
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({
        ok: true,
        config: summary,
        documents: [],
        warning: error.message,
      });
    }

    return NextResponse.json({
      ok: true,
      config: summary,
      documents: data || [],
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
