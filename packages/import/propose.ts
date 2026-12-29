// Spreadsheet → a proposed app (U077). Pure: a CSV's header and rows become a forge Spec (fields with inferred types, the rows as starting data),
// which forge lays out as a working app. The Spec is the proposal the author edits (rename a field, change a type, drop a column) and forges again.
import { forge, type Field, type Spec } from "@utopia/ai/forge";
import { readTable } from "@utopia/runtime/formats/csv";
import { newId } from "@utopia/util/id";

type Cell = string;
const DATE = /^\d{4}-\d{2}-\d{2}$/, BOOL = /^(true|false|yes|no)$/i, NUM = /^-?\d+(\.\d+)?$/;
const slug = (s: string, fallback: string) => s.trim().toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+(.)?/g, (_, c: string | undefined) => (c ?? "").toUpperCase()).replace(/^[^a-z]+/, "") || fallback;

/** The field one column most likely is. Leading zeros and code-like names stay text; a few repeated words are a choice. */
export function inferField(key: string, label: string, cells: Cell[]): Field {
  const v = cells.filter((c) => c !== "");
  const all = (re: RegExp) => v.length > 0 && v.every((c) => re.test(c));
  if (all(NUM) && !v.some((c) => /^0\d/.test(c)) && !/zip|postal|phone|account|\b(id|code|sku|ref)\b/i.test(label)) return { key, label, type: "number" };
  if (all(DATE)) return { key, label, type: "date" };
  if (all(BOOL)) return { key, label, type: "bool" };
  const distinct = [...new Set(v)];
  if (v.length >= 6 && distinct.length <= 6 && distinct.length < v.length / 2) return { key, label, type: "choice", options: distinct };
  return { key, label, type: v.some((c) => c.length > 80 || c.includes("\n")) ? "longtext" : "text" };
}

const value = (f: Field, c: Cell): unknown => (c === "" ? undefined : f.type === "number" ? Number(c) : f.type === "bool" ? /^(true|yes)$/i.test(c) : f.type === "choice" ? [c] : c);

/** A forge Spec for a CSV: one list, a field per named column, every row as starting data (up to `max`). Throws when there is nothing to propose. */
export function proposeSpec(csv: string, name: string, max = 200): Spec {
  const [head, ...rows] = readTable(csv);
  if (!head?.some((h) => h.trim()) || !rows.length) throw new Error("A spreadsheet needs a header row and at least one row");
  const used = new Set(["id", "at"]);
  const cols = head.map((h, i) => ({ i, label: h.trim() })).filter((c) => c.label).map((c) => { let key = slug(c.label, `column${c.i + 1}`); while (used.has(key)) key += "2"; used.add(key); return { ...c, key }; });
  const fields = cols.map((c) => inferField(c.key, c.label, rows.map((r) => (r[c.i] ?? "").trim())));
  const seed = rows.slice(0, max).map((r) => Object.fromEntries(cols.flatMap((c, n) => { const x = value(fields[n], (r[c.i] ?? "").trim()); return x === undefined ? [] : [[c.key, x]]; })));
  const id = slug(name, "my-list").replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`).replace(/^-+/, "") || `app-${newId().slice(0, 6)}`;
  return { id, name, icon: "table", color: "#4A6FA5", desc: `${name}, from a spreadsheet`, item: "row", items: "rows", fields, seed };
}

/** The proposal as an app, plus what the author may want to check. The spec comes back too: edit it and `forge` it again. */
export function proposeApp(csv: string, name: string) {
  const spec = proposeSpec(csv, name);
  const notes = [
    ...spec.fields.filter((f) => f.type === "choice").map((f) => `${f.label}: a few repeated words, so a choice of ${f.options!.join(", ")}`),
    ...spec.fields.filter((f) => f.type === "text" && /zip|postal|phone|account|\b(id|code|sku|ref)\b/i.test(f.label)).map((f) => `${f.label}: kept as text so leading zeros stay`),
    ...(readTable(csv).length - 1 > spec.seed.length ? [`only the first ${spec.seed.length} rows are kept as starting data`] : []),
  ];
  return { spec, notes, app: forge(spec) };
}
