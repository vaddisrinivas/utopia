import { isShut, keepLocked } from "@utopia/runtime/shut";
import { toast } from "@utopia/core/ui";
import { tell } from "@utopia/util/changes";
import { library } from "@utopia/device/device";
import { csvLists, parseImport, withItems } from "@utopia/import/csvApp";
import { icsSkipped } from "@utopia/blocks/calendar";
import { loadIcal } from "@utopia/blocks/ical";
import { toImport, SOURCES, type Import, type ImportRow, type Source } from "@utopia/import";
import * as files from "@utopia/sync/files";
import { locale } from "@utopia/core/host";
import { ops, provide, system } from "../capabilities";
import { kept, taken } from "@utopia/device/mediaStore";
import { fileName, sum } from "@utopia/sync/folder";
import { b64 } from "@utopia/util/bytes";
import { isWeb } from "@utopia/util/platform";
import type { Bundle } from "@utopia/import/zip";
import { nm, said, w } from "../strings/localize";
import { refused } from "./doctor";
import { lazyApp } from "./kit";
import { sourceOf } from "./importTell";
const app = lazyApp("import");
const SHOWN = 4;
/** Imported rows go in through the write door: the list as it is now, and a refusal is said. */
const put = (id: string, list: string, items: Import["items"], how: "append" | "replace") => isShut(id) ? { ok: false as const, text: w("{name} is closed on this device", { name: library.get(id)?.name ?? id }) } : library.change(id, (now) => { const next = { [list]: withItems(now, list, items, how)[list] }; return how === "replace" ? keepLocked(id, { [list]: now?.[list] }, next) : next; });
/** One import in progress: where from, its rows, then the app and list it lands in and the preview. Parsers are pure; only this reads a file or writes data. */
let s: { src?: Source; zip?: Zip; had?: string[]; rows?: ImportRow[]; file?: string; bad?: { title: string; why?: string }[]; app?: string; list?: string; imp?: Import; err?: string; sure?: boolean } = {};
const few = (l: string[]) => l.slice(0, 8).join("; ") + (l.length > 8 ? `; ${w("and {p1} more", { p1: l.length - 8 })}` : "");
const many = (n: number) => w(n === 1 ? "1 row" : "{n} rows", { n });
const pkg = () => library.all().find((a) => a.utopia.id === s.app);
/** The rows whose number stayed as text: said, never guessed at. */
const notRead = (u: Import["unread"]) => (u.length ? [{ text: w("Not understood, kept as text: {things}.", { things: u.slice(0, 8).map((x) => `${w("row {n}", { n: x.row })}, ${x.field} “${x.text}”`).join("; ") + (u.length > 8 ? `; ${w("and {p1} more", { p1: u.length - 8 })}` : "") }) }] : []);
type Zip = { all: Bundle; as: typeof import("@utopia/import/zip") };
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;
/** What a ZIP brings into the chosen list: Notes takes pages and databases, any other list takes rows. `replace`: also what is there already. */
const fromZip = ({ all, as }: Zip, replace = false): Import => {
  const list = s.list!, data = library.data(s.app!), lost = s.src!.lost.filter((l) => all.files.size || l !== "page images and files");
  if (s.app === "notes" && list === "pages") {
    const { items, had } = as.zipNotes(all, replace ? [] : (data?.pages as Record<string, unknown>[] | undefined));
    s.had = had;
    return { mapped: ["title", "folder"], unknown: [], unread: [], lost: lost.filter((l) => l === "relations and rollups"), items };
  }
  const imp = toImport(pkg()!, data, list, as.zipRows(all, list), { ...s.src!, lost }, locale()), own = (t: { title: string }) => t.title.toLowerCase() === list.toLowerCase();
  return { ...imp, lost: [...imp.lost, ...(all.tables.some(own) ? [...all.tables.filter((t) => !own(t)), ...all.pages].map((t) => w("the list {name}", { name: t.title })) : [])] };
};
let adding = false; // its files are being kept: a second tap waits for nothing and adds nothing
const WEB_ROOM = 2 * 2 ** 20; // a browser keeps pictures inside the app's data, where room is short
/** The items with the files they name kept on this device, as if picked; one that can't be stays as its name, and is in `left`. */
async function withFiles(z: Zip, app: string, items: Import["items"]): Promise<{ items: Import["items"]; left: string[] }> {
  const text = JSON.stringify(items), at = new Map<string, string>(), left: string[] = [];
  let room = WEB_ROOM;
  for (const mark of new Set(text.match(/zip:[^\s")\\]+/g))) {
    const path = z.as.zipFile(mark), b = z.all.files.get(path)?.(), ext = path.split(".").pop()!.toLowerCase(), pic = /^(png|jpe?g|gif|webp|avif|svg)$/.test(ext);
    if (!z.all.files.has(path)) continue; // the person's own words
    at.set(mark, path);
    if (!b || (isWeb() && pic && b.length > room)) { left.push(path.split("/").pop()!); continue; }
    if (isWeb() && pic) { room -= b.length; at.set(mark, `data:image/${ext.replace("jpg", "jpeg").replace("svg", "svg+xml")};base64,${b64(b)}`); continue; }
    const n = fileName(app, sum(b), ext);
    taken(n);
    await kept.put(n, b, "");
    at.set(mark, pic ? (await kept.url(n))! : `media:${n}`);
  }
  return { left, items: at.size ? (JSON.parse(text, (_, v) => (typeof v === "string" ? v.replace(/zip:[^\s")\\]+/g, (m) => at.get(m) ?? m) : v)) as Import["items"]) : items };
}
let given: { of: typeof s; bytes: Uint8Array } | undefined; // a file picked before its source was known: the source tapped next reads it, and another one if that fails, until the import starts over
const waiting = () => (given?.of === s ? given.bytes : undefined);
const pickBytes = async (types: string[]) => waiting() ?? files.pickBytes(types);
const pickText = async (types: string[]) => { const b = waiting(); return b ? new TextDecoder().decode(b) : files.pickText(types); };
const lists = () => { const p = pkg(); return p && !isShut(s.app!) ? csvLists(p, library.data(s.app!)) : []; };

/** What stays out of the import, said before anything is added. */
const leftOut = (imp: Import, p: ReturnType<typeof pkg>) => [...(s.had?.length ? [{ text: w("Already in {name}, left as it is: {things}.", { name: nm(p), things: few(s.had) }) }] : []), ...(imp.unknown.length ? [{ text: w("Skipped, no matching field: {fields}.", { fields: imp.unknown.join(", ") }) }] : []), ...notRead(imp.unread), ...(s.bad?.length ? [{ text: w("Could not be read, left out: {things}.", { things: few(s.bad.map((b) => `“${b.title}”${b.why ? ` (${b.why})` : ""}`)) }) }] : [])];
/** The picked file read by its source: a ZIP by zip.ts, which loads now. */
const readPicked = async (source: Source, data: string | Uint8Array): Promise<Pick<typeof s, "zip" | "rows" | "bad">> => {
  if (source.zip && typeof data !== "string" && (source.id === "zip" || isZip(data))) {
    const as = await import("@utopia/import/zip"), all = as.readZip(data, source.id);
    return { zip: { all, as }, rows: as.zipRows(all), bad: all.skipped };
  }
  const rows = typeof data === "string" ? source.parse(data, locale()) : source.bytes!(data);
  return { rows, bad: source.id === "ical" && typeof data === "string" ? icsSkipped(data) : (rows as { skipped?: { title: string; why?: string }[] }).skipped };
};

/** Settings › Import: pick where the data comes from, a file, then the app and list it lands in; preview, then append or replace. */
provide("import", "The import in progress: where from, the picked file, the app and list it lands in, and the preview", () => {
    const { src, imp, list = "" } = s, p = pkg(), ls = lists();
    return {
      app: s.app ?? "",
      err: s.err ? [{ text: s.err }] : [],
      sources: src ? [] : SOURCES.map(({ id, label, hint }) => ({ id, label: w(label), hint: w(hint) })),
      from: src ? [{ title: w("From {label}", { label: src.label }), sub: s.file }] : [],
      choose: src && !imp ? [{}] : [],
      pickList: p && ls.length > 1 && !imp ? [{ lists: ls.map((name) => ({ name, n: String((library.data(s.app!)?.[name] as unknown[] | undefined)?.length ?? 0) })) }] : [],
      none: src && p && !ls.length && !imp ? [{}] : [],
      preview: imp ? [{
        summary: w("{rows} for {list}. Matched: {fields}.", { rows: many(imp.items.length), list, fields: imp.mapped.join(", ") }),
        skipped: leftOut(imp, p),
        lost: imp.lost.length ? [{ text: w("Not kept: {things}.", { things: imp.lost.map((l) => w(l)).join(", ") }) }] : [],
        head: imp.mapped.map((m) => ({ v: m })),
        rows: imp.items.slice(0, SHOWN).map((it) => ({ cells: imp.mapped.map((m) => ({ v: it[m] === undefined ? "" : String(it[m]) })) })),
        more: imp.items.length > SHOWN ? [{ text: w("and {p1} more", { p1: imp.items.length - SHOWN }) }] : [],
        sure: s.sure ? [{ text: w("**Replace everything in {list}?**", { list }).replaceAll("**", "") }] : [],
        unsure: s.sure ? [] : [{}],
      }] : [],
    };
}, { reset: () => void (s = {}) });
const pickList = (name: string) => {
      s = { ...s, list: name, imp: undefined, had: undefined, err: "" };
      try { s.imp = s.zip ? fromZip(s.zip) : toImport(pkg()!, library.data(s.app!), s.list!, s.rows!, s.src, locale()); } catch (e) { s.err = said(e, false); }
};
ops("import", {
  pick: ["Pick an export file for a source; reads and parses it", "id:string", async (a) => {
      const source = SOURCES.find((o) => o.id === a.id)!;
      s.err = "";
      try {
        const data = source.bytes ? await pickBytes(source.types) : await pickText(source.types);
        if (data === null) return;
        if (source.id === "ical" || source.id === "vcard") await loadIcal(); // the reader arrives after Home (ADR 0063)
        const read = await readPicked(source, data), n = read.rows!.length;
        if (!n) return void (s.err = w("That file had nothing to import."));
        s = { src: source, ...read, file: w(n === 1 ? "1 item" : "{n} items", { n }) };
      } catch (e) {
        s.err = (!(e instanceof SyntaxError) && said(e, false)) || w("That file couldn't be read.");
      }
  }],
  reset: ["Start over", "", () => void (s = {})],
  app: ["Choose the app the data lands in", "id:string", (a) => {
      s = { src: s.src, zip: s.zip, rows: s.rows, file: s.file, bad: s.bad, app: String(a.id) };
      const ls = lists();
      if (ls.length === 1) pickList(ls[0]); else if (s.zip && a.id === "notes") pickList("pages");
  }],
  list: ["Choose the list; previews the import", "name:string", (a) => pickList(String(a.name))],
  back: ["Back to choosing the app and list", "", () => void (s = { ...s, imp: undefined, list: undefined, sure: false })],
  sure: ["Ask, or stop asking, before replacing", "on:boolean", (a) => void (s.sure = !!a.on)],
  run: ["Add the previewed rows to the list, or replace it with them", "how:string", async (a) => {
      const { imp, zip, list = "", app: id = "" } = s, how = a.how === "replace" ? "replace" : "append";
      if (!imp || !pkg() || adding) return;
      let items = imp.items, left: string[] = [];
      if (zip) { adding = true; try { ({ items, left } = await withFiles(zip, id, how === "replace" ? fromZip(zip, true).items : items)); } finally { adding = false; } }
      library.keep(id, "Before an import");
      const out = put(id, list, items, how);
      if (!out.ok) return void (s.err = out.text); // the preview stays, to try again
      toast(w(how === "replace" ? "Replaced {rows} in {list}" : "Added {rows} in {list}", { rows: many(items.length), list }) + (left.length ? `. ${w("Could not be read, left out: {things}.", { things: few(left) })}` : ""));
      s = {};
      tell();
  }],
});
ops("import", {
  csv: ["Pick a CSV file and add its rows to one of an app's lists (the toast's Undo and History bring the old data back)", "id:string list:string", async (a) => {
    const id = String(a.id), list = String(a.list), p = library.get(id);
    try {
      const text = p && await pickText(["text/csv", "text/comma-separated-values", "text/plain"]);
      if (!p || text === null) return;
      const { items, unread } = parseImport(p, library.data(id), list, text, locale());
      library.keep(id, "Before a CSV import");
      const out = put(id, list, items, "append");
      if (!out.ok) return void toast(out.text);
      toast([w("Added {rows} in {list}", { rows: many(items.length), list }), ...notRead(unread).map((n) => n.text)].join(". "));
      tell();
    } catch (e) { refused({ error: e }); toast(said(e, false) || w("That file couldn't be read.")); }
  }],
});
export const imports = system("import", app);
ops("import", {
  any: ["Pick a file from another app: what it is, is read from the file; one that can't be told waits for its source", "", async () => {
    s.err = ""; given = undefined;
    let name = "";
    const bytes = await files.pickBytes([], (n) => void (name = n)).catch((e) => void (s.err = said(e, false) || w("That file couldn't be read.")));
    if (!bytes) return;
    given = { of: s, bytes };
    const id = sourceOf(bytes, name);
    return id ? imports.ops!.pick({ id }) : void (s.err = w("Utopia can't tell which app this file is from. Tap it in the list."));
  }],
});
