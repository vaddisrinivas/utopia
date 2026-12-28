// Any app → a ZIP of Markdown and CSV (ADR 0177), the form zip.ts reads and Notion's own Import takes. Pure but for `get`, which gives a kept file's bytes.
import { zipSync, type Zippable } from "fflate";
import type { JsonObject } from "@utopia/a2ui";
import { toCsv } from "@utopia/blocks/csvText";
import { make, run } from "@utopia/blocks/editor";
import { blocksToMd, noteBlocks } from "@utopia/blocks/noteMd";
import { isDb, mapBlocks, walk, type DbBlock } from "@utopia/blocks/notionTree";
import { titleOf, rowTitle } from "@utopia/blocks/notionEdit";
import { propText } from "@utopia/blocks/notionView";
import type { Block, Page, PropertyValue } from "@utopia/blocks/notion";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { unb64, utf8 } from "@utopia/util/bytes";
import { shaHex } from "@utopia/util/hash";
import { csvLists, exportCsv } from "@utopia/import/csvApp";
import { outside } from "@utopia/import/zip";

type Note = { id: string; title?: string; body?: string; children?: Block[]; tags?: unknown; folder?: string; parent?: string; trashed?: boolean; sketch?: string };
/** A title as a file name every system takes. */
const safe = (s: unknown) => String(s ?? "").replace(/[\\/:*?"<>|#%[\]\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).replace(/^\.+|[. ]+$/g, "") || "Untitled";
/** A link from one file to another, as Markdown writes it. */
const link = (from: string, to: string) => { const a = from.split("/").slice(0, -1), b = to.split("/"); let n = 0; while (n < a.length && a[n] === b[n]) n++; return [...a.slice(n).map(() => ".."), ...b.slice(n)].map((s) => encodeURIComponent(s).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))).join("/"); };
const cell = (v: PropertyValue | undefined, names: Map<string, string>) => (v?.type === "checkbox" ? (v.checkbox ? "Yes" : "No") : v?.type === "date" ? [v.date?.start, v.date?.end].filter(Boolean).join(" → ") : v?.type === "relation" ? v.relation.map((r) => names.get(r.id) ?? "").filter(Boolean).join(", ") : propText(v));

type Place = (dir: string, title: unknown) => string;
/** Notes as files: a page a .md, what stands under it in a folder of its name, a database a .csv with its records' pages in a folder of its. */
function notesOut(all: Note[], place: Place, taken: Set<string>, out: Map<string, string>) {
  const notes = all.filter((n) => !n.trashed), at = new Map<string, string>(), names = new Map<string, string>(), tree = new Map(notes.map((n) => [n.id, Array.isArray(n.children) ? n.children : noteBlocks(n)]));
  const under = Map.groupBy(notes, (n) => (n.parent && n.parent !== n.id && tree.has(n.parent) ? n.parent : "")), top = under.get("") ?? [];
  for (const n of top) if (n.folder) taken.add(safe(n.folder).toLowerCase()); // a page never stands where a folder does: it would own what is in it
  const put = (n: Note, dir: string) => { if (at.has(n.id)) return; const p = place(dir, n.title); at.set(n.id, p); for (const k of under.get(n.id) ?? []) put(k, `${p}/`); };
  for (const n of top) put(n, n.folder ? `${safe(n.folder)}/` : "");
  for (const n of notes) put(n, ""); // two that name each other as parent
  for (const kids of tree.values()) for (const b of walk(kids)) if (isDb(b)) for (const r of b.child_database.database.rows) names.set(r.id, rowTitle(b.child_database.database.schema, r));
  const byTitle = new Map([...notes].reverse().map((n) => [String(n.title ?? "").trim().toLowerCase(), at.get(n.id)!]));
  const page = (path: string, title: unknown, lines: string[], kids: Block[]) => {
    const md = blocksToMd(mapBlocks(kids, (b) => (isDb(b) ? make("paragraph", [run(safe(b.child_database.title), {}, link(path, table(b, `${path}/`)))]) : b)));
    const linked = outside(md, (s) => s.replace(/\[\[([^\]\n]+)\]\]/g, (as, t: string) => { const to = byTitle.get(t.trim().toLowerCase()); return to ? `[${t}](${link(path, `${to}.md`)})` : as; }));
    out.set(`${path}.md`, `${[`# ${String(title ?? "").replace(/\s+/g, " ").trim()}`, lines.join("\n"), linked].filter(Boolean).join("\n\n")}\n`);
  };
  const table = (b: DbBlock, dir: string): string => {
    const { title, database: { schema, rows } } = b.child_database, first = titleOf(schema), cols = [first, ...Object.keys(schema.properties).filter((k) => k !== first)], path = place(dir, title), row = (r: Page) => cols.map((k) => cell(r.properties[k], names));
    out.set(`${path}.csv`, toCsv([cols, ...rows.map(row)]));
    for (const r of rows) if (r.children?.length) page(place(`${path}/`, rowTitle(schema, r)), rowTitle(schema, r), row(r).flatMap((v, i) => (i && v && !v.includes("\n") ? [`${cols[i]}: ${v}`] : [])), r.children);
    return `${path}.csv`;
  };
  for (const n of notes) page(at.get(n.id)!, n.title, Array.isArray(n.tags) && n.tags.length ? [`Tags: ${n.tags.join(", ")}`] : [], tree.get(n.id)!);
  return notes.some((n) => n.sketch) ? ["sketch"] : [];
}

/** The ZIP, and the names of what it could not hold: files not on this device, and "sketch" for a drawing. */
export async function zipOut(pkg: UtopiaPackage, data: JsonObject, get: (name: string) => Promise<{ bytes: Uint8Array } | null>): Promise<{ bytes: Uint8Array<ArrayBuffer>; left: string[] }> {
  const out = new Map<string, string>(), files: Zippable = {}, taken = new Set(["files"]);
  const place: Place = (dir, title) => { const stem = dir + safe(title); let p = stem; for (let n = 2; taken.has(p.toLowerCase()); n++) p = `${stem} ${n}`; taken.add(p.toLowerCase()); return p; };
  const left = new Set(pkg.utopia.id === "notes" ? notesOut((data.pages ?? []) as unknown as Note[], place, taken, out) : []);
  if (pkg.utopia.id !== "notes") for (const l of csvLists(pkg, data)) if ((data[l] as unknown[] | undefined)?.length) out.set(`${place("", l)}.csv`, exportCsv(pkg, data, l));
  // A picture or file the text names goes in beside it, once, and the text names it there.
  for (const [path, text] of out) {
    let t = text;
    for (const [uri, mime, b, own] of text.matchAll(/data:\w+\/([\w.+-]+);base64,([A-Za-z0-9+/=]+)|(?:media:|file:[^\s)",]*\/)(f-[a-z0-9-]+\.[a-z0-9]{1,5})/g)) {
      const bytes = b ? unb64(b) : (await get(own!).catch(() => null))?.bytes, name = own ?? `${shaHex(bytes!, 16)}.${mime!.replace("jpeg", "jpg").replace(/\+.*$/, "")}`;
      if (!bytes) { left.add(name); continue; }
      files[`files/${name}`] = bytes;
      t = t.split(uri).join(link(path, `files/${name}`));
    }
    files[path] = utf8(t);
  }
  return { bytes: zipSync(files), left: [...left] };
}
