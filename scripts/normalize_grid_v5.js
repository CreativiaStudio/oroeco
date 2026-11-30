require("./_loadEnv");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");

const R2_BUCKET = process.env.R2_BUCKET_NAME || "oroeco-media";
const R2_PUBLIC_URL = (
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL ||
  "https://pub-b188305c4a244b49b7f08a50cfc80bd0.r2.dev"
).replace(/\/+$/, "");

const s3 = new S3Client({
  region: "auto",
  endpoint:
    process.env.R2_ENDPOINT ||
    `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const CANVAS_SIZE = 1000;
const CORE_TRIM_THRESHOLD = 22;
const MAX_UPSCALE = 4.25;
const EDGE_FEATHER_PX = 48;
const ORIG_EDGE_FEATHER_PX = 24;

/**
 * Target max bounding-box dimension (on 1000x1000 canvas) by subcategory/category.
 * Aligned to Unoaerre benchmark (orecchini 50%, bracciali 59%, anelli 42%) and
 * existing Oroeco catalog proportions for watches / homeware / sculptures.
 */
const TARGET_MAX_SIDE_BY_KEY = {
  orecchini: 500,
  bracciali: 590,
  anelli: 420,
  collane: 640,
  ciondoli: 520,
  uomo: 750,
  donna: 750,
  orologi: 750,
  statue: 750,
  regali: 680,
  decorazioni: 680,
  casa: 680,
  natale: 680,
  default: 620,
};

function getTargetMaxSide(subcategory, category) {
  const sub = String(subcategory || "").toLowerCase().trim();
  const cat = String(category || "").toLowerCase().trim();
  return (
    TARGET_MAX_SIDE_BY_KEY[sub] ||
    TARGET_MAX_SIDE_BY_KEY[cat] ||
    TARGET_MAX_SIDE_BY_KEY.default
  );
}

function slugify(str) {
  return (
    String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "item"
  );
}

async function fetchBufferWithRetry(urlOrPath) {
  if (!/^https?:\/\//i.test(urlOrPath)) {
    return fs.readFileSync(urlOrPath);
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await fetch(urlOrPath, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
          Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8",
        },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${urlOrPath}`);
      return Buffer.from(await resp.arrayBuffer());
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw lastErr;
}

async function inspectCorners(buf) {
  const { data, info } = await sharp(buf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const pts = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
  ];
  let minRGB = 255;
  let hasAlpha = false;
  let sumR = 0, sumG = 0, sumB = 0;
  for (const [px, py] of pts) {
    const x = Math.max(0, Math.min(w - 1, px));
    const y = Math.max(0, Math.min(h - 1, py));
    const i = (y * w + x) * 4;
    if (data[i + 3] < 245) hasAlpha = true;
    minRGB = Math.min(minRGB, data[i], data[i + 1], data[i + 2]);
    sumR += data[i];
    sumG += data[i + 1];
    sumB += data[i + 2];
  }
  return {
    width: w,
    height: h,
    hasAlphaCorners: hasAlpha,
    cornerMinRGB: minRGB,
    avg: {
      r: Math.round(sumR / 4),
      g: Math.round(sumG / 4),
      b: Math.round(sumB / 4),
    },
  };
}

/**
 * Normalize any product image onto a uniform 1000x1000 pure-white WebP canvas
 * using fixed max-side framing per subcategory (shadow-preserving).
 * If the source has a uniform near-white/warm-cream studio backdrop (e.g. Stroili #F5F1EE),
 * flood-fills both exterior and enclosed flat backdrop regions to pure #FFFFFF.
 */
async function normalizeToGridV5(origBuf, { targetMaxSide }) {
  const corners = await inspectCorners(origBuf);
  const satSpan =
    Math.max(corners.avg.r, corners.avg.g, corners.avg.b) -
    Math.min(corners.avg.r, corners.avg.g, corners.avg.b);
  const hasUniformOffWhiteBackdrop =
    !corners.hasAlphaCorners &&
    corners.cornerMinRGB >= 225 &&
    corners.cornerMinRGB < 252 &&
    satSpan <= 16;

  const bg =
    corners.hasAlphaCorners || corners.cornerMinRGB >= 242 || hasUniformOffWhiteBackdrop
      ? { r: 255, g: 255, b: 255, alpha: 1 }
      : { r: corners.avg.r, g: corners.avg.g, b: corners.avg.b, alpha: 1 };

  const flatRaw = await sharp(origBuf)
    .flatten({ background: bg })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const origW = flatRaw.info.width;
  const origH = flatRaw.info.height;
  const data = Buffer.from(flatRaw.data);

  if (hasUniformOffWhiteBackdrop) {
    const { r: br, g: bgG, b: bb } = corners.avg;
    const visited = new Uint8Array(origW * origH);
    const q = [];
    const dist = (p) => Math.abs(data[p] - br) + Math.abs(data[p + 1] - bgG) + Math.abs(data[p + 2] - bb);

    const pushSeed = (x, y) => {
      const idx = y * origW + x;
      if (!visited[idx] && dist(idx * 4) <= 22) {
        visited[idx] = 1;
        q.push(idx);
      }
    };
    for (let x = 0; x < origW; x++) { pushSeed(x, 0); pushSeed(x, origH - 1); }
    for (let y = 0; y < origH; y++) { pushSeed(0, y); pushSeed(origW - 1, y); }
    // Also seed enclosed flat background regions (inside bracelet loops / hoop earrings)
    for (let y = 4; y < origH - 4; y += 4) {
      for (let x = 4; x < origW - 4; x += 4) {
        const idx = y * origW + x;
        if (visited[idx]) continue;
        if (
          dist(idx * 4) <= 10 &&
          dist((idx - 2) * 4) <= 10 &&
          dist((idx + 2) * 4) <= 10 &&
          dist((idx - 2 * origW) * 4) <= 10 &&
          dist((idx + 2 * origW) * 4) <= 10
        ) {
          visited[idx] = 1;
          q.push(idx);
        }
      }
    }

    let head = 0;
    while (head < q.length) {
      const idx = q[head++];
      const p = idx * 4;
      data[p] = 255; data[p + 1] = 255; data[p + 2] = 255; data[p + 3] = 255;
      const x = idx % origW;
      const y = (idx - x) / origW;
      if (x > 0) { const n = idx - 1; if (!visited[n] && dist(n * 4) <= 22) { visited[n] = 1; q.push(n); } }
      if (x + 1 < origW) { const n = idx + 1; if (!visited[n] && dist(n * 4) <= 22) { visited[n] = 1; q.push(n); } }
      if (y > 0) { const n = idx - origW; if (!visited[n] && dist(n * 4) <= 22) { visited[n] = 1; q.push(n); } }
      if (y + 1 < origH) { const n = idx + origW; if (!visited[n] && dist(n * 4) <= 22) { visited[n] = 1; q.push(n); } }
    }
    // Smooth 1px anti-aliased fringe adjacent to cleared pixels
    for (let y = 1; y < origH - 1; y++) {
      for (let x = 1; x < origW - 1; x++) {
        const idx = y * origW + x;
        if (visited[idx]) continue;
        if (visited[idx - 1] || visited[idx + 1] || visited[idx - origW] || visited[idx + origW]) {
          const p = idx * 4;
          const d = dist(p);
          if (d <= 45) {
            const alphaKeep = Math.min(1, Math.max(0, (d - 18) / 27));
            data[p] = Math.round(255 + (data[p] - 255) * alphaKeep);
            data[p + 1] = Math.round(255 + (data[p + 1] - 255) * alphaKeep);
            data[p + 2] = Math.round(255 + (data[p + 2] - 255) * alphaKeep);
          }
        }
      }
    }
  }

  // Feather light grey shadow border if it touches the image perimeter
  let minTop = 255, minBot = 255, minLeft = 255, minRight = 255;
  for (let x = 0; x < origW; x++) {
    const iT = x * 4;
    const iB = ((origH - 1) * origW + x) * 4;
    minTop = Math.min(minTop, data[iT], data[iT + 1], data[iT + 2]);
    minBot = Math.min(minBot, data[iB], data[iB + 1], data[iB + 2]);
  }
  for (let y = 0; y < origH; y++) {
    const iL = y * origW * 4;
    const iR = (y * origW + (origW - 1)) * 4;
    minLeft = Math.min(minLeft, data[iL], data[iL + 1], data[iL + 2]);
    minRight = Math.min(minRight, data[iR], data[iR + 1], data[iR + 2]);
  }
  const fTop = 140 < minTop && minTop < 250;
  const fBot = 140 < minBot && minBot < 250;
  const fLeft = 140 < minLeft && minLeft < 250;
  const fRight = 140 < minRight && minRight < 250;

  if (fTop || fBot || fLeft || fRight) {
    for (let y = 0; y < origH; y++) {
      const inTop = fTop && y < ORIG_EDGE_FEATHER_PX;
      const inBot = fBot && origH - 1 - y < ORIG_EDGE_FEATHER_PX;
      for (let x = 0; x < origW; x++) {
        const inLeft = fLeft && x < ORIG_EDGE_FEATHER_PX;
        const inRight = fRight && origW - 1 - x < ORIG_EDGE_FEATHER_PX;
        if (!inTop && !inBot && !inLeft && !inRight) continue;
        let s = 1;
        if (inTop) { const t = y / ORIG_EDGE_FEATHER_PX; s = Math.min(s, t * t * (3 - 2 * t)); }
        if (inBot) { const t = (origH - 1 - y) / ORIG_EDGE_FEATHER_PX; s = Math.min(s, t * t * (3 - 2 * t)); }
        if (inLeft) { const t = x / ORIG_EDGE_FEATHER_PX; s = Math.min(s, t * t * (3 - 2 * t)); }
        if (inRight) { const t = (origW - 1 - x) / ORIG_EDGE_FEATHER_PX; s = Math.min(s, t * t * (3 - 2 * t)); }
        const i = (y * origW + x) * 4;
        if (s < 1 && Math.min(data[i], data[i + 1], data[i + 2]) >= 140) {
          data[i] = Math.round(bg.r + (data[i] - bg.r) * s);
          data[i + 1] = Math.round(bg.g + (data[i + 1] - bg.g) * s);
          data[i + 2] = Math.round(bg.b + (data[i + 2] - bg.b) * s);
          data[i + 3] = 255;
        }
      }
    }
  }

  const flatPng = await sharp(data, {
    raw: { width: origW, height: origH, channels: 4 },
  })
    .png()
    .toBuffer();

  // Measure solid product core (ignoring faint studio shadows)
  let coreW = origW, coreH = origH, coreLeft = 0, coreTop = 0;
  try {
    const coreTrim = await sharp(flatPng)
      .trim({ threshold: CORE_TRIM_THRESHOLD })
      .toBuffer({ resolveWithObject: true });
    if (coreTrim.info.width >= 20 && coreTrim.info.height >= 20) {
      coreW = coreTrim.info.width;
      coreH = coreTrim.info.height;
      coreLeft = Math.max(0, -(coreTrim.info.trimOffsetLeft || 0));
      coreTop = Math.max(0, -(coreTrim.info.trimOffsetTop || 0));
    }
  } catch (_) {}

  const coreCx = coreLeft + coreW / 2;
  const coreCy = coreTop + coreH / 2;
  const maxCore = Math.max(coreW, coreH);
  const scale = Math.min(targetMaxSide / maxCore, MAX_UPSCALE);

  const scaledW = Math.max(1, Math.round(origW * scale));
  const scaledH = Math.max(1, Math.round(origH * scale));
  let resizer = sharp(flatPng).resize(scaledW, scaledH, {
    fit: "fill",
    kernel: "lanczos3",
  });
  if (scale > 2.2) resizer = resizer.sharpen({ sigma: 0.6 });
  else if (scale > 1.35) resizer = resizer.sharpen({ sigma: 0.45 });
  const scaledBuf = await resizer.png().toBuffer();

  const sCoreCx = Math.round(coreCx * scale);
  const sCoreCy = Math.round(coreCy * scale);
  const pasteX = Math.round(CANVAS_SIZE / 2 - sCoreCx);
  const pasteY = Math.round(CANVAS_SIZE / 2 - sCoreCy);

  const srcLeft = Math.max(0, -pasteX);
  const srcTop = Math.max(0, -pasteY);
  const dstLeft = Math.max(0, pasteX);
  const dstTop = Math.max(0, pasteY);
  const copyW = Math.max(1, Math.min(scaledW - srcLeft, CANVAS_SIZE - dstLeft));
  const copyH = Math.max(1, Math.min(scaledH - srcTop, CANVAS_SIZE - dstTop));

  const patchBuf = await sharp(scaledBuf)
    .extract({ left: srcLeft, top: srcTop, width: copyW, height: copyH })
    .png()
    .toBuffer();

  const canvasRaw = await sharp({
    create: {
      width: CANVAS_SIZE,
      height: CANVAS_SIZE,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([{ input: patchBuf, left: dstLeft, top: dstTop }])
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Soft outer edge feather on canvas perimeter
  const cData = Buffer.from(canvasRaw.data);
  for (let y = 0; y < CANVAS_SIZE; y++) {
    for (let x = 0; x < CANVAS_SIZE; x++) {
      const dist = Math.min(x, CANVAS_SIZE - 1 - x, y, CANVAS_SIZE - 1 - y);
      if (dist >= EDGE_FEATHER_PX) {
        if (y >= EDGE_FEATHER_PX && y < CANVAS_SIZE - EDGE_FEATHER_PX && x === EDGE_FEATHER_PX) {
          x = CANVAS_SIZE - EDGE_FEATHER_PX - 1;
        }
        continue;
      }
      const i = (y * CANVAS_SIZE + x) * 4;
      const r = cData[i], g = cData[i + 1], b = cData[i + 2];
      if ((r !== 255 || g !== 255 || b !== 255) && Math.min(r, g, b) >= 140) {
        const t = dist / EDGE_FEATHER_PX;
        const s = t * t * (3 - 2 * t);
        cData[i] = Math.round(255 + (r - 255) * s);
        cData[i + 1] = Math.round(255 + (g - 255) * s);
        cData[i + 2] = Math.round(255 + (b - 255) * s);
        cData[i + 3] = 255;
      }
    }
  }

  const outWebp = await sharp(cData, {
    raw: { width: CANVAS_SIZE, height: CANVAS_SIZE, channels: 4 },
  })
    .webp({ quality: 90 })
    .toBuffer();

  return {
    outWebp,
    coreW,
    coreH,
    targetMaxSide,
    scaledCoreMax: Math.round(maxCore * scale),
    scale: Math.round(scale * 1000) / 1000,
  };
}

async function uploadToR2(r2Key, buffer, contentType = "image/webp") {
  await s3.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: r2Key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
  return `${R2_PUBLIC_URL}/${r2Key}`;
}

module.exports = {
  R2_PUBLIC_URL,
  TARGET_MAX_SIDE_BY_KEY,
  getTargetMaxSide,
  slugify,
  fetchBufferWithRetry,
  normalizeToGridV5,
  uploadToR2,
};
