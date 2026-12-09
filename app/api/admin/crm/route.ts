import { NextResponse } from "next/server";
import { readAllAppointments } from "@/lib/appointmentsServer";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { getServiceSupabase } from "@/lib/supabase";

/**
 * Gioielleria Oroeco — CRM Admin API.
 *
 * GET  /api/admin/crm → anagrafica clienti, vendite e carrelli abbandonati.
 * POST /api/admin/crm → { action: "create_customer", ... } crea o aggiorna un cliente.
 *
 * Nota: lib/supabase.ts espone il client amministrativo (Service Role) come
 * `getServiceSupabase`; qui viene incapsulato in `getSupabaseAdmin()` così l'API
 * resta allineata al contratto richiesto senza duplicare la configurazione.
 */

export const dynamic = "force-dynamic";

type AdminClient = ReturnType<typeof getServiceSupabase>;

type CustomerPayload = {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  address: string | null;
  fiscal_code: string | null;
  vat_number: string | null;
  notes: string | null;
  customer_type: "b2c" | "b2b";
  total_spent?: number;
  total_sales_count?: number;
};

function getSupabaseAdmin(): AdminClient | null {
  try {
    return getServiceSupabase();
  } catch (error) {
    console.error("[API Admin CRM] Client Supabase admin non disponibile:", error);
    return null;
  }
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function buildCustomerPayload(body: Record<string, unknown>): CustomerPayload {
  const vatNumber = cleanText(body.vat_number ?? body.vatNumber);
  const interest = cleanText(body.interest);
  const ringSize = cleanText(body.ringSize ?? body.ring_size);
  const rawNotes = cleanText(body.notes);
  const combinedNotes = [
    interest ? `Interesse: ${interest}` : null,
    ringSize ? `Misura anello: ${ringSize}` : null,
    rawNotes,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");

  const amountNum = Number(body.amount);
  const hasAmount = Number.isFinite(amountNum) && amountNum > 0;

  return {
    first_name: cleanText(body.first_name ?? body.firstName),
    last_name: cleanText(body.last_name ?? body.lastName),
    email: cleanText(body.email),
    phone: cleanText(body.phone),
    city: cleanText(body.city),
    address: cleanText(body.address),
    fiscal_code: cleanText(body.fiscal_code ?? body.fiscalCode),
    vat_number: vatNumber,
    notes: combinedNotes || null,
    customer_type: vatNumber ? "b2b" : "b2c",
    ...(hasAmount ? { total_spent: Number(amountNum.toFixed(2)), total_sales_count: 1 } : {}),
  };
}

export async function GET(req: Request) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }
  const client = getSupabaseAdmin();

  const customers: Record<string, unknown>[] = [];
  const sales: Record<string, unknown>[] = [];
  const abandonedCarts: Record<string, unknown>[] = [];

  if (!client) {
    return NextResponse.json(
      { ok: true, customers, sales, abandonedCarts },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const { data, error } = await client
      .from("oroeco_customers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    if (data) customers.push(...data);
  } catch (error) {
    console.error("[API Admin CRM GET] Lettura oroeco_customers fallita:", error);
  }

  try {
    const { data: orderLogs } = await client
      .from("oroeco_audit_log")
      .select("details, created_at")
      .eq("category", "ORDER")
      .eq("action", "ORDER_STATUS_UPDATED")
      .order("created_at", { ascending: true })
      .limit(500);

    const shippingStatusBySaleId = new Map<string, string>();
    for (const log of orderLogs || []) {
      const det = (log?.details ?? {}) as Record<string, unknown>;
      if (typeof det.saleId === "string" && typeof det.status === "string") {
        shippingStatusBySaleId.set(det.saleId, det.status);
      }
    }

    const customersById = new Map<string, Record<string, unknown>>();
    for (const c of customers) {
      if (typeof c.id === "string") customersById.set(c.id, c);
    }

    const [{ data: salesData, error: salesErr }, { data: saleItemsData }] = await Promise.all([
      client
        .from("oroeco_sales")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500),
      client
        .from("oroeco_sale_items")
        .select("sale_id, product_name, quantity")
        .limit(2000),
    ]);

    if (salesErr) throw salesErr;

    const itemStatsBySaleId = new Map<string, { count: number; names: string[] }>();
    for (const item of saleItemsData || []) {
      const sid = String(item.sale_id || "");
      if (!sid) continue;
      const cur = itemStatsBySaleId.get(sid) || { count: 0, names: [] };
      cur.count += Number(item.quantity || 0);
      if (item.product_name && cur.names.length < 3) cur.names.push(String(item.product_name));
      itemStatsBySaleId.set(sid, cur);
    }

    for (const row of salesData || []) {
      const cust =
        typeof row.customer_id === "string" ? customersById.get(row.customer_id) : undefined;
      const itemStats = itemStatsBySaleId.get(String(row.id));
      const customerName = cust
        ? [cust.company_name, cust.first_name, cust.last_name]
            .filter((x) => typeof x === "string" && x.trim())
            .join(" ") || String(row.operator_name || "Cliente")
        : String(row.operator_name || "Cliente");
      sales.push({
        ...row,
        customer_name: customerName,
        customer_city: cust?.city ? String(cust.city) : "",
        customer_phone: cust?.phone ? String(cust.phone) : "",
        customer_email: cust?.email ? String(cust.email) : "",
        customer_sdi: cust?.sdi_code ? String(cust.sdi_code) : "",
        items_count: itemStats?.count ?? 1,
        product_name: itemStats?.names.join(", ") || "",
        shipping_status:
          shippingStatusBySaleId.get(String(row.id)) ||
          (row.payment_method === "online" ? "Da Spedire" : "Ritiro in Gioielleria"),
      });
    }
  } catch (error) {
    console.error("[API Admin CRM GET] Lettura oroeco_sales fallita:", error);
  }

  try {
    const { data, error } = await client
      .from("oroeco_abandoned_carts")
      .select("*")
      .order("last_activity_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    if (data) abandonedCarts.push(...data);
  } catch (error) {
    console.error("[API Admin CRM GET] Lettura oroeco_abandoned_carts fallita:", error);
  }

  const appointments = await readAllAppointments();

  return NextResponse.json(
    { ok: true, customers, sales, abandonedCarts, appointments },
    { headers: { "Cache-Control": "no-store" } },
  );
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
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: "Body JSON non valido" },
        { status: 400 },
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Body JSON non valido" },
      { status: 400 },
    );
  }

  const client = getSupabaseAdmin();

  if (body.action === "update_appointment_status") {
    const bookingId = cleanText(body.bookingId);
    const nextStatus = cleanText(body.status);
    if (
      !bookingId ||
      (nextStatus !== "Confermato" && nextStatus !== "Completato" && nextStatus !== "Annullato")
    ) {
      return NextResponse.json(
        { ok: false, error: "bookingId e stato valido obbligatori" },
        { status: 400 },
      );
    }
    if (!client) {
      return NextResponse.json({ ok: true, saved: "local" });
    }
    const { error } = await client.from("oroeco_audit_log").insert({
      category: "CRM",
      action: "APPOINTMENT_STATUS_UPDATED",
      operator: session.operator,
      details: { id: bookingId, status: nextStatus },
    });
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, saved: "cloud", status: nextStatus });
  }

  if (body.action === "update_order_status") {
    const saleId = cleanText(body.saleId);
    const nextStatus = cleanText(body.status);
    if (
      !saleId ||
      (nextStatus !== "Da Spedire" &&
        nextStatus !== "Ritiro in Gioielleria" &&
        nextStatus !== "Consegnato")
    ) {
      return NextResponse.json(
        { ok: false, error: "saleId e stato ordine valido obbligatori" },
        { status: 400 },
      );
    }
    if (!client) {
      return NextResponse.json({ ok: true, saved: "local", status: nextStatus });
    }
    const { error } = await client.from("oroeco_audit_log").insert({
      category: "ORDER",
      action: "ORDER_STATUS_UPDATED",
      operator: session.operator,
      details: { saleId, status: nextStatus },
    });
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, saved: "cloud", status: nextStatus });
  }

  if (body.action === "create_appointment") {
    const name = cleanText(body.name) || "Cliente";
    const [firstName, ...rest] = name.split(/\s+/);
    const bookingId = `APP-${String(body.date || "").replace(/-/g, "")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const booking = {
      id: bookingId,
      date: cleanText(body.date) || new Date().toISOString().slice(0, 10),
      time: cleanText(body.time) || "10:30",
      service: cleanText(body.reason) || "Consulenza in Gioielleria",
      firstName,
      lastName: rest.join(" "),
      phone: cleanText(body.phone) || "",
      referente: cleanText(body.referente) || session.operator,
      status: "Confermato",
      createdAt: new Date().toISOString(),
    };
    if (!client) return NextResponse.json({ ok: true, booking, saved: "local" });
    await client.from("oroeco_audit_log").insert({
      category: "CRM",
      action: "APPOINTMENT_BOOKED",
      operator: session.operator,
      details: booking,
    });
    return NextResponse.json({ ok: true, booking, saved: "cloud" });
  }

  if (body.action !== "create_customer") {
    return NextResponse.json(
      { ok: false, error: "Azione non supportata" },
      { status: 400 },
    );
  }

  const customer = buildCustomerPayload(body);

  if (!client) {
    return NextResponse.json({ ok: true, customer, saved: "local" });
  }

  try {
    const explicitId = cleanText(body.id);
    const query = explicitId
      ? client
          .from("oroeco_customers")
          .upsert({ id: explicitId, ...customer }, { onConflict: "id" })
      : client.from("oroeco_customers").insert(customer);

    const { data, error } = await query.select("*").single();

    if (error) throw error;

    return NextResponse.json({
      ok: true,
      customer: data ?? customer,
      saved: "cloud",
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error || "Errore salvataggio CRM");
    console.error("[API Admin CRM POST] Salvataggio cliente fallito:", error);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
