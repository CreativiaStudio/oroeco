import { NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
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
    const foreignOnly = url.searchParams.get("foreign") === "1";

    let query = supabase
      .from("oroeco_suppliers")
      .select("*")
      .order("is_foreign", { ascending: false })
      .order("name", { ascending: true });

    if (foreignOnly) {
      query = query.eq("is_foreign", true);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, suppliers: data || [] });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Errore lettura fornitori" },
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

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Body JSON non valido" }, { status: 400 });
  }

  const name = String(body.name || "").trim();
  const countryCode = String(body.country_code || "IT").trim().toUpperCase();
  const vatNumber = String(body.vat_number || "").trim().toUpperCase() || null;

  if (!name) {
    return NextResponse.json({ ok: false, error: "Denominazione fornitore obbligatoria." }, { status: 400 });
  }
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    return NextResponse.json({ ok: false, error: "Codice paese ISO non valido (2 lettere)." }, { status: 400 });
  }

  const isForeign = countryCode !== "IT";
  const rawTd = String(body.default_td_type || "").trim().toUpperCase();
  const defaultTdType = ["TD16", "TD17", "TD18", "TD19"].includes(rawTd) ? rawTd : isForeign ? "TD18" : null;
  const rawVatRate = Number(body.default_vat_rate);
  const defaultVatRate = Number.isFinite(rawVatRate) && rawVatRate >= 0 ? rawVatRate : 22.0;

  const payload = {
    danea_code: String(body.danea_code || "").trim() || null,
    name,
    country_code: countryCode,
    vat_number: vatNumber,
    fiscal_code: String(body.fiscal_code || "").trim().toUpperCase() || null,
    address: String(body.address || "").trim() || null,
    postal_code: String(body.postal_code || "").trim() || (isForeign ? "00000" : null),
    city: String(body.city || "").trim() || null,
    province: isForeign ? null : String(body.province || "").trim().toUpperCase() || null,
    sdi_code: String(body.sdi_code || "").trim().toUpperCase() || null,
    pec: String(body.pec || "").trim().toLowerCase() || null,
    email: String(body.email || "").trim().toLowerCase() || null,
    phone: String(body.phone || "").trim() || null,
    is_foreign: isForeign,
    default_td_type: defaultTdType,
    default_vat_rate: defaultVatRate,
    regime_fiscale: String(body.regime_fiscale || (isForeign ? "RF18" : "RF01")).trim().toUpperCase(),
    notes: String(body.notes || "").trim() || null,
  };

  try {
    const supabase = getServiceSupabase();
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : null;

    if (id) {
      const { data, error } = await supabase
        .from("oroeco_suppliers")
        .update(payload)
        .eq("id", id)
        .select("*")
        .single();
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, supplier: data });
    }

    if (vatNumber) {
      const { data: existing } = await supabase
        .from("oroeco_suppliers")
        .select("id")
        .eq("country_code", countryCode)
        .eq("vat_number", vatNumber)
        .maybeSingle();

      if (existing?.id) {
        const { data, error } = await supabase
          .from("oroeco_suppliers")
          .update(payload)
          .eq("id", existing.id)
          .select("*")
          .single();
        if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        return NextResponse.json({ ok: true, supplier: data, updated: true });
      }
    }

    const { data, error } = await supabase
      .from("oroeco_suppliers")
      .insert(payload)
      .select("*")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, supplier: data });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Errore salvataggio fornitore" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }

  const url = new URL(req.url);
  const id = (url.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: "Parametro id mancante." }, { status: 400 });
  }

  const supabase = getServiceSupabase();
  const { error } = await supabase.from("oroeco_suppliers").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
