// Media pipeline (N9): thumbnails, text from photos, and an on-device index over media, for any app.
// Pure and platform-light (no React Native imports), so apps and tests use it directly; the native arms in
// device.ts wire it to the phone — see the "thumbnail", "ocr" and "mediaSearch" cases there. Speech-to-text
// stays the existing "dictate" native (live mic); "record" plus these cover attachments end to end.
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell");

/** Case- and accent-blind text, for matching. */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** The words (2+ letters or digits, folded) a string is cut into: the unit both the index and a query share. */
export const tokens = (s: unknown): string[] => fold(String(s ?? "")).match(/[\p{L}\p{N}]{2,}/gu) ?? [];

/** A thing to search: anything with an id. Its text is `text` when given, else every string value joined. */
export type MediaItem = { id?: unknown; text?: unknown } & Record<string, unknown>;
/** One item's haystack: its `text` field when it has one, else all its string values (name, caption, OCR…) joined — so an app can pass its rows as they are. */
export const searchText = (it: MediaItem): string =>
  typeof it.text === "string" && it.text
    ? it.text
    : Object.entries(it).filter(([k, v]) => k !== "id" && typeof v === "string").map(([, v]) => v).join("  ");

/**
 * On-device ranking over media text (OCR output, captions, transcripts, file names). No model and nothing
 * leaves the device: a TF·IDF score, so a word rare across the set counts for more than a common one, scaled
 * by how much of the query an item covers. Returns ids best-first with a score, dropping items that match none.
 */
export function search(query: string, items: MediaItem[], limit = 20): { id: string; score: number }[] {
  const q = [...new Set(tokens(query))];
  if (!q.length || !items.length) return [];
  const docs = items.map((it) => ({ id: String(it.id ?? ""), terms: tokens(searchText(it)) }));
  const idf = (t: string) => Math.log((docs.length + 1) / (docs.filter((d) => d.terms.includes(t)).length + 1)) + 1;
  const weight = Object.fromEntries(q.map((t) => [t, idf(t)] as const));
  return docs
    .map((d) => {
      let score = 0, hits = 0;
      for (const t of q) {
        const tf = d.terms.reduce((n, x) => n + (x === t ? 1 : 0), 0);
        if (tf) { score += (1 + Math.log(tf)) * weight[t]; hits++; }
      }
      return { id: d.id, score: score * (hits / q.length) }; // covering more of the query ranks higher
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, limit));
}

/** A small JPEG data URL from an image URL/data URL, longest side ≤ `size`. Needs a browser canvas; throws where there is none, so the native arm can keep the phone's own file instead. */
export async function thumbnail(src: string, size = 256): Promise<string> {
  const d = (globalThis as { document?: Document }).document;
  if (!d?.createElement) throw new Error("Thumbnails need a browser canvas");
  const img = Object.assign(d.createElement("img"), { src });
  await img.decode();
  const k = Math.min(1, size / (Math.max(img.width, img.height) || size));
  const canvas = Object.assign(d.createElement("canvas"), { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.6);
}

/** Text read from an image with the browser's Shape Detection (`TextDetector`, Chromium): the lines joined, "" when it reads none. null when this browser has no text detector, so the caller can say so. */
export async function ocrImage(src: string): Promise<string | null> {
  const TD = (globalThis as { TextDetector?: new () => { detect(s: ImageBitmapSource): Promise<{ rawValue: string }[]> } }).TextDetector;
  if (!TD || typeof createImageBitmap !== "function") return null;
  const bmp = await createImageBitmap(await (await fetch(src)).blob());
  try {
    return (await new TD().detect(bmp)).map((r) => r.rawValue).join("\n");
  } finally {
    (bmp as { close?: () => void }).close?.();
  }
}

export { mediaRender, mediaTrim, trimWav } from "@utopia/capabilities/media/ops";
