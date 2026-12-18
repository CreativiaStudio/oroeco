import { NextResponse } from "next/server";
import {
  type FatturaAggiornamentoItem,
  getSdiMode,
  type SdiEnvironment,
  upsertSdiUpdateRecord,
  verifySdiWebhookToken,
} from "@/lib/sdiProvider";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!verifySdiWebhookToken(req)) {
    return NextResponse.json({ ok: false, error: "Token webhook non valido" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Payload JSON non valido" }, { status: 400 });
  }

  const items: FatturaAggiornamentoItem[] = [];
  let eventName = "webhook";

  if (Array.isArray(body)) {
    for (const entry of body) {
      if (entry && typeof entry === "object" && "id" in entry) {
        items.push(entry as FatturaAggiornamentoItem);
      }
    }
  } else if (body && typeof body === "object") {
    const obj = body as { event?: string; fattura?: FatturaAggiornamentoItem };
    if (typeof obj.event === "string" && obj.event.trim()) {
      eventName = obj.event.trim();
    }
    if (obj.fattura && typeof obj.fattura === "object" && "id" in obj.fattura) {
      items.push(obj.fattura);
    } else if ("id" in obj) {
      items.push(obj as unknown as FatturaAggiornamentoItem);
    }
  }

  if (items.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Nessun documento valido nel payload webhook." },
      { status: 400 },
    );
  }

  const mode = getSdiMode();
  const supabase = getServiceSupabase();
  const processed: Array<{
    providerDocId: number;
    direction: string;
    sdiStatus: string;
  }> = [];

  for (const item of items) {
    const itemEnv: SdiEnvironment =
      item.test !== undefined && item.test !== null
        ? Number(item.test) === 1 || item.test === true
          ? "test"
          : "prod"
        : mode;
    if (mode === "prod" && itemEnv === "test") {
      continue;
    }
    const saved = await upsertSdiUpdateRecord(supabase, item, itemEnv);
    processed.push({
      providerDocId: Number(saved.provider_doc_id),
      direction: String(saved.direction),
      sdiStatus: String(saved.sdi_status),
    });
  }

  await supabase.from("oroeco_audit_log").insert({
    category: "SDI",
    action: "SDI_WEBHOOK_RECEIVED",
    operator: "SDI_WEBHOOK",
    details: {
      event: eventName,
      mode,
      count: processed.length,
      processed,
    },
  });

  return NextResponse.json({ ok: true, processed });
}
