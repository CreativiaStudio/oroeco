import { NextRequest, NextResponse } from "next/server";
import { getAdminSessionFromRequest } from "@/lib/adminAuth";
import { MEDIA_FOLDERS } from "@/lib/media";
import {
  deleteObjectFromR2,
  listR2Objects,
  uploadBufferToR2,
} from "@/lib/r2";

export const runtime = "nodejs";

const ALLOWED_UPLOAD_FOLDERS = new Set<string>([
  ...MEDIA_FOLDERS.map((f) => f.id).filter(Boolean),
  "catalog/",
  "banners/",
  "gallery/",
]);

const PROTECTED_DELETE_PREFIXES = ["brands-official/"];

const ALLOWED_MEDIA_TYPES: Readonly<Record<string, { ext: ReadonlySet<string>; maxBytes: number }>> = {
  "image/jpeg": { ext: new Set([".jpg", ".jpeg"]), maxBytes: 15 * 1024 * 1024 },
  "image/jpg": { ext: new Set([".jpg", ".jpeg"]), maxBytes: 15 * 1024 * 1024 },
  "image/png": { ext: new Set([".png"]), maxBytes: 15 * 1024 * 1024 },
  "image/webp": { ext: new Set([".webp"]), maxBytes: 15 * 1024 * 1024 },
  "image/avif": { ext: new Set([".avif"]), maxBytes: 15 * 1024 * 1024 },
  "image/gif": { ext: new Set([".gif"]), maxBytes: 15 * 1024 * 1024 },
  "video/mp4": { ext: new Set([".mp4"]), maxBytes: 50 * 1024 * 1024 },
  "video/webm": { ext: new Set([".webm"]), maxBytes: 50 * 1024 * 1024 },
  "video/quicktime": { ext: new Set([".mov"]), maxBytes: 50 * 1024 * 1024 },
};

const ALLOWED_EXT_FALLBACK: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

function sanitizeFilename(name: string, fallbackExt: string): string {
  const parts = name.split(".");
  const rawExt = parts.length > 1 ? `.${parts.pop()!.toLowerCase()}` : fallbackExt;
  const ext = rawExt in ALLOWED_EXT_FALLBACK ? rawExt : fallbackExt;
  const base = parts
    .join(".")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base || "media"}-${Date.now().toString(36)}${ext}`;
}

export async function GET(req: NextRequest) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }
  try {
    const { searchParams } = new URL(req.url);
    const prefix = (searchParams.get("prefix") || "").replace(/\.\./g, "");
    const search = (searchParams.get("search") || "").slice(0, 100);
    const cursor = searchParams.get("cursor") || undefined;
    const maxKeys = Math.min(
      Math.max(1, Number(searchParams.get("limit") || "120") || 120),
      500,
    );

    const data = await listR2Objects({
      prefix,
      search,
      continuationToken: cursor,
      maxKeys,
    });

    return NextResponse.json(data);
  } catch (err) {
    console.error("[API Admin Media GET] Error:", err);
    return NextResponse.json({ error: "Errore lettura libreria media" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const rawFolder = String(formData.get("folder") || "uploads/").trim();
    const customName = String(formData.get("filename") || "").trim();

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "File mancante nella richiesta" },
        { status: 400 },
      );
    }

    if (rawFolder.includes("..")) {
      return NextResponse.json(
        { error: "Cartella di destinazione non valida" },
        { status: 400 },
      );
    }

    const dotIdx = file.name.lastIndexOf(".");
    const rawExt = dotIdx !== -1 ? file.name.slice(dotIdx).toLowerCase() : "";
    const declaredType = (file.type || "").split(";")[0].trim().toLowerCase();
    const resolvedMime =
      declaredType && declaredType in ALLOWED_MEDIA_TYPES
        ? declaredType
        : ALLOWED_EXT_FALLBACK[rawExt] || "";

    const rule = resolvedMime ? ALLOWED_MEDIA_TYPES[resolvedMime] : undefined;
    if (!rule || (rawExt && !rule.ext.has(rawExt))) {
      return NextResponse.json(
        {
          error:
            "Formato file non consentito. Carica solo immagini (JPG, PNG, WebP, AVIF, GIF) o video (MP4, WebM, MOV).",
        },
        { status: 400 },
      );
    }

    if (file.size <= 0 || file.size > rule.maxBytes) {
      return NextResponse.json(
        {
          error: `Dimensione file non valida (massimo ${Math.round(rule.maxBytes / (1024 * 1024))} MB).`,
        },
        { status: 413 },
      );
    }

    const folder = rawFolder.replace(/^\/+/, "").replace(/\/?$/, "/");
    const finalFolder =
      folder === "/"
        ? resolvedMime.startsWith("video/")
          ? "videos/"
          : "uploads/"
        : folder;

    if (!ALLOWED_UPLOAD_FOLDERS.has(finalFolder)) {
      return NextResponse.json(
        { error: "Cartella di upload non autorizzata" },
        { status: 400 },
      );
    }

    const fallbackExt = Array.from(rule.ext)[0] || ".jpg";
    const filename = customName
      ? sanitizeFilename(customName, fallbackExt)
      : sanitizeFilename(file.name, fallbackExt);

    const key = `${finalFolder}${filename}`;
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const item = await uploadBufferToR2({
      key,
      body: buffer,
      contentType: resolvedMime,
    });

    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    console.error("[API Admin Media POST] Error:", err);
    return NextResponse.json({ error: "Errore caricamento file multimediale" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { success: false, ok: false, error: "Accesso non autorizzato" },
      { status: 401 },
    );
  }
  try {
    const { searchParams } = new URL(req.url);
    let key = (searchParams.get("key") || "").trim();

    if (!key) {
      const body = await req.json().catch(() => ({}));
      key = String(body?.key || "").trim();
    }

    if (!key || key.includes("..") || key.startsWith("/")) {
      return NextResponse.json(
        { error: "Parametro 'key' non valido" },
        { status: 400 },
      );
    }

    if (PROTECTED_DELETE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      return NextResponse.json(
        { error: "Asset di sistema protetto da eliminazione" },
        { status: 403 },
      );
    }

    await deleteObjectFromR2(key);
    return NextResponse.json({ deleted: key });
  } catch (err) {
    console.error("[API Admin Media DELETE] Error:", err);
    return NextResponse.json({ error: "Errore eliminazione file multimediale" }, { status: 500 });
  }
}
