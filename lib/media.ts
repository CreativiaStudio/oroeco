export const R2_PUBLIC_URL = (
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL ||
  "https://pub-b188305c4a244b49b7f08a50cfc80bd0.r2.dev"
).replace(/\/+$/, "");

/**
 * Converte un path relativo (es. "/images/hero/hero-main.jpg" o "hero/hero-main.jpg")
 * nell'URL pubblico su Cloudflare R2. Mantiene intatti gli URL esterni già assoluti.
 */
export function mediaUrl(pathOrUrl: string | null | undefined): string {
  if (!pathOrUrl) return "";
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return "";

  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }

  const cleanKey = trimmed
    .replace(/^\/+/, "")
    .replace(/^images\//, "");

  return `${R2_PUBLIC_URL}/${cleanKey}`;
}

/**
 * Normalizza l'array immagini di un prodotto rimuovendo voci vuote o non stringa.
 */
export function sanitizeProductImages(images: readonly unknown[]): string[] {
  if (!Array.isArray(images)) return [];
  return images
    .map((url) => (typeof url === "string" ? url.trim() : ""))
    .filter(Boolean);
}

/**
 * Rimuove una foto all'indice specificato mantenendo coerente l'indice attivo della galleria.
 */
export function removeGalleryImageAt(
  images: readonly string[],
  activeIndex: number,
  indexToRemove: number,
): {
  images: string[];
  activeIndex: number;
  activeUrl: string;
  removedUrl: string | null;
} {
  const safeImages = Array.isArray(images) ? [...images] : [];
  const normalizedActive = Number.isFinite(activeIndex) ? Math.floor(activeIndex) : 0;

  if (indexToRemove < 0 || indexToRemove >= safeImages.length) {
    const clampedActive =
      safeImages.length === 0
        ? 0
        : Math.min(Math.max(0, normalizedActive), safeImages.length - 1);
    return {
      images: safeImages,
      activeIndex: clampedActive,
      activeUrl: safeImages[clampedActive] || "",
      removedUrl: null,
    };
  }

  const removedUrl = safeImages[indexToRemove] ?? null;
  const nextImages = safeImages.filter((_, idx) => idx !== indexToRemove);

  let nextActive = 0;
  if (nextImages.length > 0) {
    const clampedCurrent = Math.min(Math.max(0, normalizedActive), safeImages.length - 1);
    if (indexToRemove < clampedCurrent) {
      nextActive = clampedCurrent - 1;
    } else if (clampedCurrent >= nextImages.length) {
      nextActive = nextImages.length - 1;
    } else {
      nextActive = clampedCurrent;
    }
  }

  return {
    images: nextImages,
    activeIndex: nextActive,
    activeUrl: nextImages[nextActive] || "",
    removedUrl,
  };
}

export const MEDIA_FOLDERS = [
  { id: "", label: "Tutti i file" },
  { id: "products/", label: "Prodotti" },
  { id: "hero/", label: "Hero & Banner" },
  { id: "editorial/", label: "Editoriali" },
  { id: "natale/", label: "Natale" },
  { id: "brands/", label: "Loghi Brand" },
  { id: "instagram/", label: "Instagram" },
  { id: "videos/", label: "Video" },
  { id: "uploads/", label: "Caricamenti Admin" },
] as const;
