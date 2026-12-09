import crypto from "crypto";
import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { getServiceSupabase } from "@/lib/supabase";

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{8,100}$/;

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = checkRateLimit("consent_post", ip, {
    limit: 30,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: "Too many consent requests" },
      { status: 429 },
    );
  }

  try {
    const body = await req.json();
    const consentId = String(body?.consentId || "").trim().slice(0, 100);
    const visitorId = String(body?.visitorId || "").trim().slice(0, 100);
    const categories = body?.categories;
    const policyVersion = String(body?.policyVersion || "1.0").trim().slice(0, 20);

    if (!SAFE_ID_REGEX.test(consentId) || !SAFE_ID_REGEX.test(visitorId) || !categories || typeof categories !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid consent parameters" },
        { status: 400 },
      );
    }

    const rawIp = ip === "unknown" ? "127.0.0.1" : ip;
    const ipHash = crypto
      .createHash("sha256")
      .update(`${rawIp}-oroeco-privacy-salt`)
      .digest("hex")
      .substring(0, 32);

    const userAgent = (req.headers.get("user-agent") || "unknown").slice(0, 300);
    const supabase = getServiceSupabase();

    const { error } = await supabase.from("oroeco_cookie_consents").insert([
      {
        consent_id: consentId,
        visitor_id: visitorId,
        categories: {
          necessary: true,
          analytics: Boolean(categories.analytics),
          marketing: Boolean(categories.marketing),
          preferences: Boolean(categories.preferences),
        },
        ip_hash: ipHash,
        user_agent: userAgent,
        policy_version: policyVersion || "1.0",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);

    if (error) {
      console.error("[API Consent] DB error:", error);
      return NextResponse.json({ success: false, error: "Unable to record consent" }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      consentId,
      visitorId,
      recordedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[API Consent] Error:", err);
    return NextResponse.json({ success: false, error: "Unable to record consent" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const consentId = (searchParams.get("consentId") || "").trim();
    const visitorId = (searchParams.get("visitorId") || "").trim();

    if ((!consentId && !visitorId) || (consentId && !SAFE_ID_REGEX.test(consentId)) || (visitorId && !SAFE_ID_REGEX.test(visitorId))) {
      return NextResponse.json({ success: false, error: "Invalid consentId or visitorId" }, { status: 400 });
    }

    const supabase = getServiceSupabase();
    let query = supabase
      .from("oroeco_cookie_consents")
      .select("consent_id, visitor_id, categories, policy_version, created_at, updated_at")
      .order("created_at", { ascending: false });
    if (consentId) query = query.eq("consent_id", consentId);
    if (visitorId) query = query.eq("visitor_id", visitorId);

    const { data, error } = await query.limit(1).maybeSingle();

    if (error || !data) {
      return NextResponse.json({ success: false, error: "Consent not found" }, { status: 404 });
    }

    return NextResponse.json(
      { success: true, consent: data },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ success: false, error: "Unable to fetch consent" }, { status: 500 });
  }
}
