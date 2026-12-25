// What a picture shows, found on the device (native visionAsk): the words in it (the `ocr` native), its bar and QR codes, and on iPhone and iPad what it looks like (Apple Vision). `missing` names what
// this device can't find. The picture is never sent; `prompt` puts what was found and the question into words, for an app to give to `ask`.
import { UserError } from "@utopia/util/say";
import { netFetch } from "@utopia/net/fetch";
import type { Call } from "./registry";
import { argText, driver, openable } from "./deviceModule";

const TASKS = ["labels", "text", "barcodes"] as const;
type Task = (typeof TASKS)[number];
export type Seen = { labels?: { label: string; confidence: number }[]; text?: string; barcodes?: { value: string; format: string }[] };
/** What to look for: a list or one name; everything by default. */
export const tasksOf = (v: unknown): Task[] => { const want = (Array.isArray(v) ? v : [v]).map(String), l = TASKS.filter((t) => want.includes(t)); return l.length ? l : [...TASKS]; };
export function promptOf(s: Seen, ask = ""): string {
  const found = [s.labels?.length && `Looks like: ${s.labels.map((l) => `${l.label} (${Math.round(l.confidence * 100)}%)`).join(", ")}.`, s.text?.trim() && `Text in the picture:\n${s.text.trim()}`, s.barcodes?.length && `Codes: ${s.barcodes.map((b) => b.value).join(", ")}.`].filter(Boolean);
  return `A picture was looked at on the device. ${found.join("\n") || "Nothing was recognised in it."}${ask ? `\n\nQuestion: ${ask}` : ""}`;
}
/** Each way of looking gives null where this device has none. */
export const eyes: { [T in Task]: (src: string, web: boolean) => Promise<Seen[T] | null> } = {
  labels: async (src, web) => (web ? null : (await driver.device()?.labels?.(src)) ?? null),
  text: async (src) => { try { return String(await (await import("./device")).native("ocr", src)); } catch (e) { if (e instanceof UserError) return null; throw e; } }, // it says in a sentence when a device can't read
  barcodes: async (src, web) => {
    if (!web) return (await (await import("expo-camera")).scanFromURLAsync(src)).map((b) => ({ value: b.data, format: b.type }));
    await import("./zxing");
    const D = (globalThis as { BarcodeDetector?: new () => { detect(i: ImageBitmapSource): Promise<{ rawValue: string; format: string }[]> } }).BarcodeDetector ?? (await import("barcode-detector/pure")).BarcodeDetector;
    const bmp = await createImageBitmap(await (await netFetch("shell")(src)).blob());
    try { return (await new D().detect(bmp)).map((b) => ({ value: b.rawValue, format: b.format })); } finally { bmp.close(); }
  },
};
export const ops = {
  visionAsk: async (c: Call) => {
    const uri = argText(c, "uri"), tasks = tasksOf(c.a.tasks), seen: Seen = {}, missing: Task[] = [];
    if (!uri) throw new UserError("Choose a picture first");
    if (/^https?:/.test(uri)) throw new UserError("That is a web address: save the file on this device first");
    const src = await openable(uri);
    for (const t of tasks) { const r = await eyes[t](src, c.web); if (r === null) missing.push(t); else Object.assign(seen, { [t]: r }); }
    if (missing.length === tasks.length) throw new UserError("This device can't look at pictures that way");
    return { ...seen, missing, prompt: promptOf(seen, String(c.a.ask ?? "")) };
  },
};
