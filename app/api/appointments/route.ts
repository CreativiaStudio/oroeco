import { NextResponse } from "next/server";
import { getScheduleForDate } from "@/lib/appointments";
import {
  readAllAppointments,
  type StoredAppointmentBooking,
} from "@/lib/appointmentsServer";
import { STORE_CONTACT } from "@/lib/brandPolicy";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { getServiceSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function cleanText(val: unknown, max: number): string {
  return String(val ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const date = (searchParams.get("date") || "").trim();
  if (!date) {
    return NextResponse.json(
      { ok: false, error: "Parametro date (YYYY-MM-DD) obbligatorio" },
      { status: 400 },
    );
  }

  const schedule = getScheduleForDate(date);
  const allBookings = await readAllAppointments();
  const bookedSlots = Array.from(
    new Set(
      allBookings
        .filter((b) => b.date === date && b.status !== "Annullato")
        .map((b) => b.time),
    ),
  );
  const availableSlots = schedule.slots.filter((slot) => !bookedSlots.includes(slot));

  return NextResponse.json(
    {
      ok: true,
      date,
      isOpen: schedule.isOpen,
      label: schedule.label,
      allSlots: schedule.slots,
      availableSlots,
      bookedSlots,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit("appointments_post", ip, {
    limit: 6,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Troppe richieste di prenotazione. Riprova tra qualche minuto." },
      { status: 429 },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "Payload non valido" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "JSON non valido" }, { status: 400 });
  }

  const firstName = cleanText(body.firstName, 60);
  const lastName = cleanText(body.lastName, 60);
  const phone = cleanText(body.phone, 30);
  const email = cleanText(body.email, 120).toLowerCase();
  const date = cleanText(body.date, 10);
  const time = cleanText(body.time, 10);
  const service = cleanText(body.service, 100) || "Consulenza in Gioielleria";
  const brand = cleanText(body.brand, 80);
  const referenteRaw = cleanText(body.referente || "Qualsiasi", 20);
  const referente = ["Renato", "Patrizia", "Chiara"].includes(referenteRaw)
    ? referenteRaw
    : "Qualsiasi";
  const notes = cleanText(body.notes, 400);

  if (!firstName || !phone || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !time) {
    return NextResponse.json(
      { ok: false, error: "Nome, telefono, data (YYYY-MM-DD) e orario sono obbligatori." },
      { status: 400 },
    );
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { ok: false, error: "Indirizzo email non valido." },
      { status: 400 },
    );
  }

  const schedule = getScheduleForDate(date);
  if (!schedule.isOpen || !schedule.slots.includes(time)) {
    return NextResponse.json(
      { ok: false, error: `Lo slot ${time} del ${date} non rientra negli orari di apertura.` },
      { status: 400 },
    );
  }

  const allBookings = await readAllAppointments();
  const conflict = allBookings.find(
    (b) => b.date === date && b.time === time && b.status !== "Annullato",
  );
  if (conflict) {
    return NextResponse.json(
      { ok: false, error: "Questo orario è appena stato prenotato. Scegli un altro slot." },
      { status: 409 },
    );
  }

  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const bookingId = `APP-${date.replace(/-/g, "")}-${suffix}`;
  const booking: StoredAppointmentBooking = {
    id: bookingId,
    date,
    time,
    service,
    ...(brand ? { brand } : {}),
    firstName,
    lastName,
    phone,
    ...(email ? { email } : {}),
    referente,
    ...(notes ? { notes } : {}),
    status: "Confermato",
    createdAt: new Date().toISOString(),
  };

  try {
    const supabase = getServiceSupabase();
    const { error: logErr } = await supabase.from("oroeco_audit_log").insert({
      category: "CRM",
      action: "APPOINTMENT_BOOKED",
      operator: referente === "Qualsiasi" ? "Renato" : referente,
      details: booking,
    });

    if (logErr) {
      throw logErr;
    }

    // Crea una nuova anagrafica solo se non già presente; mai sovrascrivere un cliente esistente da form pubblico.
    if (email) {
      const noteLine = `[APPUNTAMENTO ${date} ${time}] ${service}${brand ? ` · ${brand}` : ""}`;
      const { data: existingCustomer } = await supabase
        .from("oroeco_customers")
        .select("id")
        .eq("email", email)
        .maybeSingle();

      if (!existingCustomer?.id) {
        await supabase.from("oroeco_customers").insert({
          customer_type: "b2c",
          first_name: firstName,
          last_name: lastName || null,
          email,
          phone,
          notes: noteLine,
        });
      }
    }
  } catch (error) {
    console.error("[API Appointments POST] Errore salvataggio Supabase:", error);
    return NextResponse.json(
      { ok: false, error: "Impossibile registrare la prenotazione al momento." },
      { status: 500 },
    );
  }

  const fullName = [firstName, lastName].filter(Boolean).join(" ");
  const waMsg = `Ciao ORO&CO! Ho appena prenotato dal sito (${bookingId}) per il ${date} alle ${time} — ${service}${brand ? ` (${brand})` : ""} · Referente: ${referente}. Nome: ${fullName}.`;
  const whatsappConfirmUrl = `${STORE_CONTACT.whatsappHref}?text=${encodeURIComponent(waMsg)}`;

  return NextResponse.json(
    { ok: true, booking, whatsappConfirmUrl },
    { status: 201 },
  );
}
