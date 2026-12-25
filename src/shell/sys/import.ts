import { isShut } from "@utopia/runtime/shut";
import { toast } from "@utopia/core/ui";
import { tell } from "@utopia/util/changes";
import { library } from "@utopia/device/device";
import { csvLists, parseImport, withItems } from "@utopia/import/csvApp";
import { icsSkipped } from "@utopia/blocks/calendar";
import { loadIcal } from "@utopia/blocks/ical";
import { toImport, SOURCES, type Import, type ImportRow, type Source } from "@utopia/import";
import { pickBytes, pickText } from "@utopia/sync/files";
import { locale } from "@utopia/core/host";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { refused } from "./doctor";
import { lazyApp } from "./kit";
const app = lazyApp("import");
const SHOWN = 4;
/** Imported rows go in through the write door: the list as it is now, and a refusal is said. */
const put = (id: string, list: string, items: Import["items"], how: "append" | "replace") => isShut(id) ? { ok: false as const, text: w("{name} is closed on this device", { name: library.get(id)?.name ?? id }) } : library.change(id, (now) => ({ [list]: withItems(now, list, items, how)[list] }));
/** One import in progress: where from, its rows, then the app and list it lands in and the preview. Parsers are pure; only this reads a file or writes data. */
let s: { src?: Source; rows?: ImportRow[]; file?: string; bad?: { title: string; why?: string }[]; app?: string; list?: string; imp?: Import; err?: string; sure?: boolean } = {};
const many = (n: number) => w(n === 1 ? "1 row" : "{n} rows", { n });
const pkg = () => library.all().find((a) => a.utopia.id === s.app);
/** The rows whose number stayed as text: said, never guessed at. */
const notRead = (u: Import["unread"]) => (u.length ? [{ text: w("Not understood, kept as text: {things}.", { things: u.slice(0, 8).map((x) => `${w("row {n}", { n: x.row })}, ${x.field} “${x.text}”`).join("; ") + (u.length > 8 ? `; ${w("and {p1} more", { p1: u.length - 8 })}` : "") }) }] : []);
const lists = () => { const p = pkg(); return p && !isShut(s.app!) ? csvLists(p, library.data(s.app!)) : []; };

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
        skipped: [...(imp.unknown.length ? [{ text: w("Skipped, no matching field: {fields}.", { fields: imp.unknown.join(", ") }) }] : []), ...notRead(imp.unread), ...(s.bad?.length ? [{ text: w("Could not be read, left out: {things}.", { things: s.bad.slice(0, 8).map((b) => `“${b.title}”${b.why ? ` (${b.why})` : ""}`).join("; ") + (s.bad.length > 8 ? `; ${w("and {p1} more", { p1: s.bad.length - 8 })}` : "") }) }] : [])],
        lost: imp.lost.length ? [{ text: w("Not kept: {things}.", { things: imp.lost.map((l) => w(l)).join(", ") }) }] : [],
        head: imp.mapped.map((m) => ({ v: `**${m}**` })),
        rows: imp.items.slice(0, SHOWN).map((it) => ({ cells: imp.mapped.map((m) => ({ v: it[m] === undefined ? "" : String(it[m]) })) })),
        more: imp.items.length > SHOWN ? [{ text: w("and {p1} more", { p1: imp.items.length - SHOWN }) }] : [],
        sure: s.sure ? [{ text: w("**Replace everything in {list}?**", { list }) }] : [],
        unsure: s.sure ? [] : [{}],
      }] : [],
    };
}, { reset: () => void (s = {}) });
const pickList = (name: string) => {
      s = { ...s, list: name, imp: undefined, err: "" };
      try { s.imp = toImport(pkg()!, library.data(s.app!), s.list!, s.rows!, s.src, locale()); } catch (e) { s.err = (e as Error).message; }
};
ops("import", {
  pick: ["Pick an export file for a source; reads and parses it", "id:string", async (a) => {
      const source = SOURCES.find((o) => o.id === a.id)!;
      s.err = "";
      try {
        const data = source.bytes ? await pickBytes(source.types) : await pickText(source.types);
        if (data === null) return;
        if (source.id === "ical" || source.id === "vcard") await loadIcal(); // the reader arrives after Home (ADR 0063)
        const rows = typeof data === "string" ? source.parse(data, locale()) : source.bytes!(data);
        if (!rows.length) return void (s.err = w("That file had nothing to import."));
        s = { src: source, rows, bad: source.id === "ical" && typeof data === "string" ? icsSkipped(data) : (rows as { skipped?: { title: string; why?: string }[] }).skipped, file: w(rows.length === 1 ? "1 item" : "{n} items", { n: rows.length }) };
      } catch (e) {
        s.err = (e as Error).message || w("That file couldn't be read.");
      }
  }],
  reset: ["Start over", "", () => void (s = {})],
  app: ["Choose the app the data lands in", "id:string", (a) => {
      s = { src: s.src, rows: s.rows, file: s.file, bad: s.bad, app: String(a.id) };
      const ls = lists();
      if (ls.length === 1) pickList(ls[0]);
  }],
  list: ["Choose the list; previews the import", "name:string", (a) => pickList(String(a.name))],
  back: ["Back to choosing the app and list", "", () => void (s = { ...s, imp: undefined, list: undefined, sure: false })],
  sure: ["Ask, or stop asking, before replacing", "on:boolean", (a) => void (s.sure = !!a.on)],
  run: ["Add the previewed rows to the list, or replace it with them", "how:string", (a) => {
      const { imp, list = "", app: id = "" } = s, how = a.how === "replace" ? "replace" : "append";
      if (!imp || !pkg()) return;
      library.keep(id, "Before an import");
      const out = put(id, list, imp.items, how);
      if (!out.ok) return void (s.err = out.text); // the preview stays, to try again
      toast(w(how === "replace" ? "Replaced {rows} in {list}" : "Added {rows} in {list}", { rows: many(imp.items.length), list }));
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
    } catch (e) { refused({ error: e }); toast((e as Error).message || w("That file couldn't be read.")); }
  }],
});
export const imports = system("import", app);
