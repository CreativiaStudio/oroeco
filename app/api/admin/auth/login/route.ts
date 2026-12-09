import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_SECONDS,
  createAdminSessionToken,
  isAdminAuthConfigured,
  verifyAdminCredentials,
} from "@/lib/adminAuth";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_PER_WINDOW = 10;

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit("admin_login", ip, {
    limit: MAX_ATTEMPTS_PER_WINDOW,
    windowMs: LOGIN_WINDOW_MS,
  });

  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Troppi tentativi di accesso. Riprova tra qualche minuto." },
      { status: 429 },
    );
  }

  if (!isAdminAuthConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Credenziali gestionale non configurate sul server (impostare ADMIN_PASSWORD nelle variabili d'ambiente).",
      },
      { status: 503 },
    );
  }

  let operator = "Renato";
  let password = "";
  try {
    const body = (await req.json()) as { operator?: unknown; password?: unknown };
    if (typeof body.operator === "string" && body.operator.trim()) {
      operator = body.operator.trim();
    }
    if (typeof body.password === "string") {
      password = body.password;
    }
  } catch {
    return NextResponse.json({ ok: false, error: "Richiesta non valida." }, { status: 400 });
  }

  const verified = await verifyAdminCredentials(operator, password);
  if (!verified.ok) {
    if (verified.reason === "unconfigured") {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Credenziali gestionale non configurate sul server (impostare ADMIN_PASSWORD nelle variabili d'ambiente).",
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false, error: "Credenziali non valide." }, { status: 401 });
  }

  const token = await createAdminSessionToken({
    operator: verified.operator,
    role: verified.role,
  });

  const res = NextResponse.json({
    ok: true,
    operator: verified.operator,
    role: verified.role,
  });

  res.cookies.set({
    name: ADMIN_SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });

  return res;
}
