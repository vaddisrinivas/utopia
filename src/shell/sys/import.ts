import { toast } from "../../renderer/ui";
import { tell } from "../undo";
import { library } from "../../utopia/device";
import { csvLists, withItems } from "../../utopia/csv";
import { toImport, SOURCES, type Import, type ImportRow, type Source } from "../../../packages/import";
import { pickText } from "../../../packages/native/files";
import app from "../../../apps/system/import.utopia.json";
import type { Sys } from "./kit";

import { w } from "../strings/localize";
const SHOWN = 4;
/** One import in progress: where from, its rows, then the app and list it lands in and the preview. Parsers are pure; only this reads a file or writes data. */
let s: { src?: Source; rows?: ImportRow[]; file?: string; app?: string; list?: string; imp?: Import; err?: string; sure?: boolean } = {};
const many = (n: number) => w(n === 1 ? "1 row" : "{n} rows", { n });
const pkg = () => library.all().find((a) => a.utopia.id === s.app);
const lists = () => { const p = pkg(); return p ? csvLists(p, library.data(s.app!)) : []; };

/** Settings › Import: pick where the data comes from, a file, then the app and list it lands in; preview, then append or replace. */
export const imports: Sys = {
  app,
  reset: () => void (s = {}),
  state: () => {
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
        skipped: imp.unknown.length ? [{ text: w("Skipped, no matching field: {fields}.", { fields: imp.unknown.join(", ") }) }] : [],
        lost: imp.lost.length ? [{ text: w("Not kept: {things}.", { things: imp.lost.map((l) => w(l)).join(", ") }) }] : [],
        head: imp.mapped.map((m) => ({ v: `**${m}**` })),
        rows: imp.items.slice(0, SHOWN).map((it) => ({ cells: imp.mapped.map((m) => ({ v: it[m] === undefined ? "" : String(it[m]) })) })),
        more: imp.items.length > SHOWN ? [{ text: w("and {p1} more", { p1: imp.items.length - SHOWN }) }] : [],
        sure: s.sure ? [{ text: w("**Replace everything in {list}?**", { list }) }] : [],
        unsure: s.sure ? [] : [{}],
      }] : [],
    };
  },
  ops: {
    pick: async (a) => {
      const source = SOURCES.find((o) => o.id === a.id)!;
      s.err = "";
      try {
        const text = await pickText(source.types);
        if (text === null) return;
        const rows = source.parse(text);
        if (!rows.length) return void (s.err = w("That file had nothing to import."));
        s = { src: source, rows, file: w(rows.length === 1 ? "1 item" : "{n} items", { n: rows.length }) };
      } catch (e) {
        s.err = (e as Error).message || w("That file couldn't be read.");
      }
    },
    reset: () => void (s = {}),
    app: (a) => {
      s = { src: s.src, rows: s.rows, file: s.file, app: String(a.id) };
      const ls = lists();
      if (ls.length === 1) imports.ops!.list({ name: ls[0] });
    },
    list: (a) => {
      s = { ...s, list: String(a.name), imp: undefined, err: "" };
      try { s.imp = toImport(pkg()!, library.data(s.app!), s.list!, s.rows!, s.src); } catch (e) { s.err = (e as Error).message; }
    },
    back: () => void (s = { ...s, imp: undefined, list: undefined, sure: false }),
    sure: (a) => void (s.sure = !!a.on),
    run: (a) => {
      const { imp, list = "", app: id = "" } = s, how = a.how === "replace" ? "replace" : "append";
      if (!imp || !pkg()) return;
      library.keep(id, "Before an import");
      library.save(id, withItems(library.data(id), list, imp.items, how));
      toast(w(how === "replace" ? "Replaced {rows} in {list}" : "Added {rows} in {list}", { rows: many(imp.items.length), list }));
      s = {};
      tell();
    },
  },
};
