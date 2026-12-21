// Rich clipboard (ADR 0070, R4): one item carries text, HTML, an image, a file and/or an app-typed record, written under their own MIME types so another app (or another Utopia window) reads back
// the richest form it understands and every other program still gets text/plain or text/html. The app-typed record also rides inside the HTML (data-utopia-item), because browsers drop custom types.
export type ClipFile = { name: string; type: string; uri: string };
/** A record of an app, as dragged or copied: `remove` names the source app's own action that deletes it (a move runs it after the target took the record). */
export type AppItem = { app: string; collection: string; row: Record<string, unknown>; remove?: string };
export type ClipItem = { text?: string; html?: string; image?: string; file?: ClipFile; item?: AppItem };
export type Flavors = Record<string, string>;

export const ITEM_MIME = "application/x-utopia-item";
const FILE_MIME = "application/x-utopia-file";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const un = (s: string) => s.replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const tag = (item: AppItem) => ` data-utopia-item="${esc(JSON.stringify(item))}"`;

/** The flavors to put on a clipboard (or a drag): plain text is always there when anything is. */
export function encode(c: ClipItem): Flavors {
  const f: Flavors = {}, text = c.text ?? (c.item ? String(c.item.row.title ?? c.item.row.name ?? c.item.row.id ?? "") : c.html?.replace(/<[^>]+>/g, "") ?? c.file?.name);
  if (text !== undefined) f["text/plain"] = text;
  if (c.html !== undefined || c.item) f["text/html"] = c.item ? `<div${tag(c.item)}>${c.html ?? esc(text ?? "")}</div>` : c.html!;
  if (c.image) f["text/uri-list"] = c.image;
  if (c.file) f[FILE_MIME] = JSON.stringify(c.file);
  if (c.item) f[ITEM_MIME] = JSON.stringify(c.item);
  return f;
}
const json = <T,>(s: string | undefined): T | undefined => { try { return s ? (JSON.parse(s) as T) : undefined; } catch { return undefined; } };
const valid = (i: AppItem | undefined): AppItem | undefined => (i && typeof i.app === "string" && typeof i.collection === "string" && i.row && typeof i.row === "object" ? i : undefined);
/** The richest reading of what was pasted or dropped. */
export function decode(f: Flavors): ClipItem {
  const html = f["text/html"], inHtml = /data-utopia-item="([^"]*)"/.exec(html ?? ""), item = valid(json<AppItem>(f[ITEM_MIME])) ?? valid(json<AppItem>(inHtml ? un(inHtml[1]) : undefined));
  const image = /^data:image\//.test(f["text/uri-list"] ?? "") ? f["text/uri-list"] : undefined, file = json<ClipFile>(f[FILE_MIME]);
  return { ...(f["text/plain"] !== undefined && { text: f["text/plain"] }), ...(html !== undefined && !item && { html }), ...(image && { image }), ...(file && { file }), ...(item && { item }) };
}

type Clip = { write?: (items: unknown[]) => Promise<void>; read?: () => Promise<{ types: readonly string[]; getType(t: string): Promise<Blob> }[]>; writeText?: (t: string) => Promise<void>; readText?: () => Promise<string> };
const api = () => (globalThis.navigator as unknown as { clipboard?: Clip } | undefined)?.clipboard;
/** Copy: every flavor the browser allows (text and HTML), the record inside the HTML. Falls back to text alone. */
export async function copy(c: ClipItem): Promise<void> {
  const f = encode(c), cb = api(), CI = (globalThis as unknown as { ClipboardItem?: new (d: Record<string, Blob>) => unknown }).ClipboardItem;
  if (cb?.write && CI) return cb.write([new CI(Object.fromEntries(["text/plain", "text/html"].filter((t) => f[t] !== undefined).map((t) => [t, new Blob([f[t]], { type: t })])))]);
  await cb?.writeText?.(f["text/plain"] ?? "");
}
/** Paste: from a paste event's data when given (no permission prompt), else from the clipboard API. */
export async function paste(from?: { getData(type: string): string }): Promise<ClipItem> {
  if (from) return decode(Object.fromEntries(["text/plain", "text/html", "text/uri-list", ITEM_MIME, FILE_MIME].map((t) => [t, from.getData(t)]).filter(([, v]) => v)));
  const cb = api(), f: Flavors = {};
  for (const it of (await cb?.read?.()) ?? []) for (const t of it.types) if (t === "text/plain" || t === "text/html") f[t] = await (await it.getType(t)).text();
  if (!Object.keys(f).length && cb?.readText) f["text/plain"] = await cb.readText();
  return decode(f);
}
