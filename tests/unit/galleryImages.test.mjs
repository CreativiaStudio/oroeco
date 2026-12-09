import assert from "node:assert/strict";
import test from "node:test";
import { removeGalleryImageAt, sanitizeProductImages } from "../../lib/media.ts";

test("sanitizeProductImages normalizza URL con spazi, scarta vuoti/non-stringhe e gestisce input non array", () => {
  assert.deepEqual(sanitizeProductImages([]), []);
  assert.deepEqual(sanitizeProductImages(null), []);
  assert.deepEqual(sanitizeProductImages(undefined), []);
  assert.deepEqual(
    sanitizeProductImages([
      "  https://cdn.example.com/1.webp ",
      "",
      "   ",
      null,
      undefined,
      123,
      "https://cdn.example.com/2.webp",
    ]),
    [
      "https://cdn.example.com/1.webp",
      "https://cdn.example.com/2.webp",
    ],
  );
});

test("removeGalleryImageAt rimuove la seconda foto mantenendo attiva la prima", () => {
  const res = removeGalleryImageAt(["A", "B", "C"], 0, 1);
  assert.deepEqual(res.images, ["A", "C"]);
  assert.equal(res.activeIndex, 0);
  assert.equal(res.activeUrl, "A");
  assert.equal(res.removedUrl, "B");
});

test("removeGalleryImageAt sposta activeIndex a 0 eliminando la seconda foto attiva su due", () => {
  const res = removeGalleryImageAt(["A", "B"], 1, 1);
  assert.deepEqual(res.images, ["A"]);
  assert.equal(res.activeIndex, 0);
  assert.equal(res.activeUrl, "A");
  assert.equal(res.removedUrl, "B");
});

test("removeGalleryImageAt mantiene activeIndex puntato alla successiva eliminando la seconda attiva su tre", () => {
  const res = removeGalleryImageAt(["A", "B", "C"], 1, 1);
  assert.deepEqual(res.images, ["A", "C"]);
  assert.equal(res.activeIndex, 1);
  assert.equal(res.activeUrl, "C");
  assert.equal(res.removedUrl, "B");
});

test("removeGalleryImageAt scala activeIndex quando viene eliminata una foto precedente", () => {
  const res = removeGalleryImageAt(["A", "B", "C"], 2, 0);
  assert.deepEqual(res.images, ["B", "C"]);
  assert.equal(res.activeIndex, 1);
  assert.equal(res.activeUrl, "C");
  assert.equal(res.removedUrl, "A");
});

test("removeGalleryImageAt svuota la galleria eliminando l'ultima foto rimasta", () => {
  const res = removeGalleryImageAt(["A"], 0, 0);
  assert.deepEqual(res.images, []);
  assert.equal(res.activeIndex, 0);
  assert.equal(res.activeUrl, "");
  assert.equal(res.removedUrl, "A");
});

test("removeGalleryImageAt ignora indici fuori range senza alterare la galleria", () => {
  const neg = removeGalleryImageAt(["A", "B"], 1, -1);
  assert.deepEqual(neg.images, ["A", "B"]);
  assert.equal(neg.activeIndex, 1);
  assert.equal(neg.activeUrl, "B");
  assert.equal(neg.removedUrl, null);

  const high = removeGalleryImageAt(["A", "B"], 1, 99);
  assert.deepEqual(high.images, ["A", "B"]);
  assert.equal(high.activeIndex, 1);
  assert.equal(high.activeUrl, "B");
  assert.equal(high.removedUrl, null);

  const empty = removeGalleryImageAt([], 0, 0);
  assert.deepEqual(empty.images, []);
  assert.equal(empty.activeIndex, 0);
  assert.equal(empty.activeUrl, "");
  assert.equal(empty.removedUrl, null);
});
