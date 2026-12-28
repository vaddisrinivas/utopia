// A ZIP of Markdown and CSV → pages and tables (ADR 0177). What differs between sources is a row in sources.json, never code here:
// `skip` (files that are not content), `cut` (the id at the end of a name), `zips` (the ZIPs inside that are more of the same export). Pure: paths are only ever names.
import { unzipSync, type UnzipFileInfo } from "fflate";
import { parseCsv } from "@utopia/blocks/csvText";
import { make, textOf } from "@utopia/blocks/editor";
import { blocksToMd, mdToBlocks } from "@utopia/blocks/noteMd";
import { notionDb, type RowProp } from "@utopia/blocks/notionRows";
import { mapBlocks } from "@utopia/blocks/notionTree";
import type { Block } from "@utopia/blocks/notion";
import { MAX_MEDIA } from "@utopia/runtime/formats/apkg";
import { FORMATS, type ImportRow } from "@utopia/runtime/formats/formats";
import { shaHex } from "@utopia/util/hash";
import { newId } from "@utopia/util/id";
import { safeKeys } from "@utopia/util/obj";
import { UserError } from "@utopia/util/say";
import { keyed } from "./csvApp";
import { inferField } from "./propose";
import { TABLE } from "./rows";

export type ZipSource = { id: string; skip: string; cut: string; zips: string };
export const ZIPS: ZipSource[] = TABLE.flatMap(({ id, zip }) => (zip ? [{ id, ...zip }] : []));
const ENDING = /(?:_all)?\.csv$|\.md$/i, DEEP = 3, FILES = 50_000, KEEP = 25 * 2 ** 20; // KEEP: the largest file an app keeps (native/device.ts)
/** `raw` is where the file stood, without its ending; `path` the same without the source's ids. */
type At = { raw: string; path: string; title: string };
type Page = At & { body: string; front: ImportRow };
type Table = At & { head: string[]; rows: { cells: string[]; body?: string }[] };
export type Bundle = { src: ZipSource; pages: Page[]; tables: Table[]; files: Map<string, () => Uint8Array | undefined>; skipped: { title: string; why?: string }[] };

const up = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/"))), last = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** A path or link as plain names under `dir`: no root, no way out. */
const join = (dir: string, p: string) => p.replace(/\\/g, "/").split("/").reduce<string[]>((a, s) => (s === ".." ? a.slice(0, -1) : s && s !== "." ? [...a, s] : a), dir ? dir.split("/") : []).join("/");
const decoded = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** A name packed as UTF-8 without saying so was read a byte at a time. */
const named = (s: string) => { try { return /[\x80-\xff]/.test(s) && !/[^\0-\xff]/.test(s) ? new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0))) : s; } catch { return s; } };
const text = (b: Uint8Array) => { if (b.includes(0)) throw new Error(); return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/\r\n?/g, "\n"); };
/** Those entries unpacked; one that can't be is given to `bad`, and the rest still come. */
const unpack = (zip: Uint8Array, names: string[], bad: (n: string) => void): [string, Uint8Array][] => {
  const want = new Set(names), half = names.length >> 1;
  try { return names.length ? Object.entries(unzipSync(zip, { filter: (f) => want.has(f.name) })) : []; } catch { return half ? [...unpack(zip, names.slice(0, half), bad), ...unpack(zip, names.slice(half), bad)] : (bad(names[0]!), []); }
};

const MONTHS = "January February March April May June July August September October November December".split(" ");
/** "December 3, 2026", with a time or not, as an ISO date; anything else as it is. */
const iso = (s: string) => {
  const m = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d\d)(?: ([AP])M)?)?$/.exec(s), mo = m ? MONTHS.indexOf(m[1]!) + 1 : 0, two = (n: number | string) => String(n).padStart(2, "0");
  return !m || !mo ? s : `${m[3]}-${two(mo)}-${two(m[2]!)}${m[4] ? `T${two(m[6] ? (Number(m[4]) % 12) + (m[6] === "P" ? 12 : 0) : m[4])}:${m[5]}` : ""}`;
};
/** The `Key: value` lines a record's page opens with, and what follows them. */
const props = (body: string) => {
  const lines = body.split("\n");
  const n = lines.findIndex((l) => !/^[^:\n]{1,60}:(?: |$)/.test(l)), k = n < 0 ? lines.length : n;
  return { lines: lines.slice(0, k).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()] as const), rest: lines.slice(k).join("\n").trim() };
};

const pageOf = (at: Omit<At, "title">, t: string): Page => {
  const [front] = /^---\n/.test(t) && !t.includes("\n\f\n") ? FORMATS.markdown!.read(t) : [], h = front ? null : /^\s*#(?:[ \t]+(.*))?(?:\n|$)/.exec(t);
  return { ...at, title: String(front?.title ?? h?.[1]?.trim() ?? "") || last(at.path), body: front ? String(front.text ?? "") : (h ? t.slice(h[0].length) : t).trim(), front: front ?? {} };
};
const tableOf = (at: Omit<At, "title">, t: string, cell: (s: string) => string): Table => {
  const [head = [], ...rows] = parseCsv(t), taken = new Set<string>();
  /** Every column has a name of its own, one that sync can carry. */
  const column = (h: string, i: number) => { const was = Object.keys(safeKeys({ [h.trim().replace(/^\$+/, "") || `Column ${i + 1}`]: 0 }) as object)[0]!; let k = was; for (let n = 2; taken.has(k.toLowerCase()); n++) k = `${was} ${n}`; taken.add(k.toLowerCase()); return k; };
  return { ...at, title: last(at.path), head: head.map(column), rows: rows.map((r) => ({ cells: head.map((_, i) => (i ? cell(r[i] ?? "") : (r[i] ?? ""))) })) };
};

export function readZip(zip: Uint8Array, source: string): Bundle {
  const src = ZIPS.find((s) => s.id === source)!, skip = new RegExp(src.skip), cut = new RegExp(src.cut, "i"), more = new RegExp(src.zips, "i"), out: Bundle = { src, pages: [], tables: [], files: new Map(), skipped: [] }, seen = new Set<string>();
  let bytes = MAX_MEDIA, count = FILES;
  const name = (s: string) => s.replace(cut, "").trim() || s, bad = (title: string) => void out.skipped.push({ title });
  /** A link to another file in a cell is that file's name. */
  const cell = (s: string) => iso(s.replace(/ \((?!\w+:)(?:[^()\n]|\([^()\n]*\))+\.(?:md|csv)\)/g, "").replace(/^(?!\w+:)\S+\.md$/, (p) => name(last(decoded(p)).slice(0, -3))));
  /** What a ZIP says it holds that is content, within what this app will unpack. */
  const list = (data: Uint8Array) => {
    const all: UnzipFileInfo[] = [];
    unzipSync(data, { filter: (f) => (all.push(f), false) });
    if ((count -= all.length) < 0) throw new UserError("That ZIP holds more than {n} files, too many to read.", { n: FILES });
    const { read = [], keep = [] } = Object.groupBy(all.filter((f) => !f.name.endsWith("/") && !skip.test(join("", named(f.name)))), (f) => (/\.(md|csv)$/i.test(f.name) || more.test(f.name) ? "read" : "keep"));
    if ((bytes -= read.reduce((n, f) => n + f.originalSize, 0)) < 0) throw new UserError("That ZIP unpacks to more than {mb} MB, too much to read here. Export it in smaller parts.", { mb: MAX_MEDIA / 2 ** 20 });
    return { read, keep };
  };
  const take = (file: string, b: Uint8Array) => {
    const raw = file.replace(ENDING, ""), at = { raw, path: raw.split("/").map(name).join("/") }, t = text(b), key = `${raw}\n${t}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (/\.csv$/i.test(file)) out.tables.push(tableOf(at, t, cell)); else out.pages.push(pageOf(at, t));
  };
  const open = (data: Uint8Array, deep: number) => {
    if (deep > DEEP) throw new UserError("That ZIP holds ZIPs inside ZIPs, more than {n} deep, so it was not opened.", { n: DEEP });
    const { read, keep } = list(data);
    for (const f of keep) out.files.set(join("", named(f.name)), () => (f.originalSize > KEEP ? undefined : unpack(data, [f.name], () => undefined)[0]?.[1]));
    const got = new Map(unpack(data, read.map((f) => f.name), (n) => bad(last(named(n)))).map(([n, b]) => [join("", named(n)), b]));
    for (const [file, b] of got) try {
      if (/\.zip$/i.test(file)) open(b, deep + 1);
      else if (!/\.csv$/i.test(file) || !got.has(file.replace(/\.csv$/i, "_all.csv"))) take(file, b); // else a view of the table that _all.csv holds whole
    } catch (e) { if (e instanceof UserError) throw e; bad(last(file)); }
  };
  try { open(zip, 0); } catch (e) { throw e instanceof UserError ? e : new UserError("That ZIP couldn't be read: it is damaged, or not a ZIP."); }
  // A record's own page stands in a folder named like its table: it is the row's text, not one more item.
  const owner = owners(out.tables), rowsOf = new Map(out.tables.map((t) => [t, Map.groupBy(t.rows, (r) => r.cells[0]?.trim() ?? "")]));
  out.pages = out.pages.filter((p) => {
    const t = owner(up(p.raw), up(p.path)), { lines, rest } = props(p.body), score = (r: Table["rows"][number]) => lines.filter(([k, v]) => { const i = t!.head.indexOf(k); return i > 0 && cell(v) === r.cells[i]; }).length;
    const row = t && rowsOf.get(t)!.get(p.title)?.filter((r) => r.body === undefined).sort((x, y) => score(y) - score(x))[0]; // records may share a name: the values tell which
    if (row) row.body = [lines.filter(([k]) => !t!.head.includes(k)).map(([k, v]) => `${k}: ${v}`).join("\n"), rest].filter(Boolean).join("\n\n");
    return !row;
  });
  return out;
}
/** Finds whose folder a path is: by the exact name first, then by the name without ids. */
const owners = <T extends At>(all: T[]) => { const by = new Map<string, T>(); for (const x of all) { by.set(`=${x.raw}`, x); if (!by.has(x.path)) by.set(x.path, x); } return (raw: string, path = raw) => by.get(`=${raw}`) ?? by.get(path); };
const print = (...x: unknown[]) => shaHex(JSON.stringify(x), 20);
/** A kept file's place in the ZIP, until the picture itself is stored. */
const kept = (at: string) => `zip:${encodeURIComponent(at).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))}`;
export const zipFile = (mark: string) => decoded(mark.slice(4));
/** Everything as rows for a list; when a table has the list's own name, only that table's. */
export function zipRows(b: Bundle, list?: string): ImportRow[] {
  const only = b.tables.filter((t) => t.title.toLowerCase() === list?.toLowerCase()), key = (h: string) => (/^(external ?id|id)$/i.test(h) ? "externalId" : h);
  return [
    ...(only.length ? [] : b.pages).map((p): ImportRow => { const { lines, rest } = props(p.body); return { ...p.front, ...Object.fromEntries(lines.map(([k, v]) => [k.toLowerCase(), iso(v)])), title: p.title, ...(rest ? { text: rest } : {}), folder: last(up(p.path)), externalId: print(p.path, p.title, p.body), $raw: p.body }; }),
    ...(only.length ? only : b.tables).flatMap((t) => t.rows.map((r): ImportRow => ({ externalId: print(t.path, r), ...(r.body ? { [t.head.some((h) => h.toLowerCase() === "text") ? "page" : "text"]: r.body } : {}), ...Object.fromEntries(t.head.flatMap((h, i) => { const v = r.cells[i]!, at = join(up(t.raw), decoded(v)); return v === "" ? [] : [[key(h), b.files.has(at) ? kept(at) : v]]; })) }))),
  ];
}

type Note = Record<string, unknown> & { id: string; title: string };
/** Runs `f` on Markdown outside its code fences. */
export const outside = (md: string, f: (s: string) => string) => md.split(/(^[ \t]*```[\s\S]*?^[ \t]*```[ \t]*$)/m).map((s, i) => (i % 2 ? s : f(s))).join("");
const TYPES: Partial<Record<string, RowProp["type"]>> = { number: "number", date: "date", bool: "checkbox", choice: "select" };
/** Everything as notes: a page is a note under the page whose folder it stood in; a table is a database block, where a page links to it or in a note of its own. Notes already in `now` (not in its Trash) are left out and named in `had`. */
export function zipNotes(b: Bundle, now: readonly Record<string, unknown>[] = []): { items: Note[]; had: string[] } {
  const id = keyed(b.src.id), at = new Date().toISOString(), live = new Map(now.map((r) => [r.id, !r.trashed])), page = owners(b.pages), tableAt = owners(b.tables), used = new Set<At>();
  const own = (...x: unknown[]) => { const i = id(print(...x)).id; return live.get(i) === false ? newId() : i; };
  const ids = new Map<At, string>([...b.pages.map((p) => [p, own(p.path, p.title, p.body)] as const), ...b.tables.map((t) => [t, own(t.path, t.head, t.rows)] as const)]), titles = new Map([...ids].reverse().map(([p, i]) => [p.title.toLowerCase(), i]));
  const blocks = (md: string, dir: string): Block[] => {
    const to = (href: string) => { const file = join(dir, decoded(href)), raw = file.replace(ENDING, ""); return { file, t: /\.csv$/i.test(file) ? tableAt(raw) : undefined, p: /\.md$/i.test(file) ? page(raw) : undefined }; };
    const marked = outside(md, (s) => s
      .replace(/^\[[^\]\n]*\]\((?!\w+:)(.+\.csv)\)$/gim, (all, href: string) => { const { t } = to(href); return t && !used.has(t) ? (used.add(t), `\n\u0001${b.tables.indexOf(t)}\n`) : all; })
      .replace(/(!?)\[([^\]\n]*)\]\((?!\w+:)((?:[^()\n]|\([^()\n]*\))+)\)/g, (all, pic: string, words: string, href: string) => { const { file, t, p } = to(href), hit = t ?? p; return pic ? (b.files.has(file) ? `![${words}](${kept(file)})` : all) : hit ? `[[${hit.title}]]` : all; }));
    return mapBlocks(mdToBlocks(marked, titles), (x) => { const m = /^\u0001(\d+)$/.exec(textOf(x)), t = m && b.tables[Number(m[1])]; return t ? database(t) : x; });
  };
  const database = (t: Table): Block => {
    const spec = t.head.map((name, i): RowProp => { const f = inferField(name, name, t.rows.map((r) => r.cells[i]!.replace(/^(\d{4}-\d\d-\d\d)T\d\d:\d\d$/, "$1"))); return { name, field: String(i), type: i ? (TYPES[f.type] ?? "rich_text") : "title", options: f.options }; });
    const { schema, rows } = notionDb(t.rows.map((r, n) => ({ ...Object.fromEntries(r.cells.map((c, i) => [i, spec[i]!.type === "checkbox" ? /^(yes|true)$/i.test(c) : c])), id: `${ids.get(t)}-${n + 1}` })), { id: ids.get(t)!, title: t.title, props: spec });
    rows.forEach((r, n) => { const kids = blocks(t.rows[n]!.body ?? "", t.raw); if (kids.length) r.children = kids; });
    return { ...make("child_database"), child_database: { title: t.title, views: [{ id: "v1", name: "Table", type: "table" }], database: { schema, rows } } } as unknown as Block;
  };
  const note = (x: At, children: Block[], tags: unknown = []): Note => {
    let raw = x.raw, path = x.path, over: At | undefined;
    do { raw = up(raw); path = up(path); over = page(raw, path) ?? tableAt(raw, path); } while (path && (!over || used.has(over))); // a table standing in a page has no note of its own
    return { id: ids.get(x)!, icon: "", title: x.title, body: blocksToMd(children), children, tags, pinned: false, locked: false, photo: "", remind: "", updated: at, created: at, folder: over ? "" : last(up(x.path)), color: "", sketch: "", archived: false, trashed: false, parent: over ? ids.get(over)! : "" };
  };
  const made = b.pages.map((p) => { const [, tags, rest] = /^Tags: (.*)(?:\n+|$)([\s\S]*)$/.exec(p.body) ?? []; return [p, blocks(rest ?? p.body, up(p.raw)), tags?.split(/, */) ?? p.front.labels ?? []] as const; }); // first, so that the tables standing in a page are known
  const items = [...made.map(([p, kids, tags]) => note(p, kids, tags)), ...b.tables.filter((t) => !used.has(t)).map((t) => note(t, [database(t)]))];
  return { items: items.filter((n) => !live.get(n.id)), had: items.filter((n) => live.get(n.id)).map((n) => n.title) };
}
