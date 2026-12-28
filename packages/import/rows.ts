// The one reader for exports that are a list of records, as JSON or CSV: sources.json says which column or JSON field goes to which of our fields, and by which rule. Pure.
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import type { ImportRow } from "@utopia/runtime/formats/formats";
import { decimalMark, parseNumber } from "@utopia/util/decimal";
import table from "./sources.json";

/** `row`: our field → [rule, column or path, …]; the first is the item's name and is always there. `in`: the key the records sit under. `skip`: a record with this set is left out. `needs`: so is one without this. `only`: so is one with another value here. `raw`: the record is kept whole. CSV columns are named in lower case. */
type Layout = { row: Record<string, string[]>; in?: string; skip?: string; needs?: string; only?: Record<string, string>; raw?: boolean };
type Row = { id: string; label: string; hint: string; types: string[]; lost: string[]; zip?: { skip: string; cut: string; zips: string }; json?: Layout; csv?: Layout };
export const TABLE = table as unknown as Row[];

type Rec = Record<string, unknown>;
const get = (o: unknown, path: string) => path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Rec)[k] : undefined), o);
const list = (v: unknown) => (Array.isArray(v) ? (v as (Rec | null)[]) : []);
const text = (v: unknown): string => (Array.isArray(v) ? list(v).map((i) => `${i?.isChecked ? "[x]" : "[ ]"} ${text(i?.text)}`).join("\n") : v == null || typeof v === "object" ? "" : String(v));
const first = <T,>(vs: unknown[], f: (v: unknown) => T) => { for (const v of vs) { const x = f(v); if (x) return x; } return undefined; };
/** An amount no one can read stays as the file wrote it. */
class Unread { constructor(readonly wrote: string) {} }
type How = { decimal?: ReturnType<typeof decimalMark>; locale?: string };
const RULES: Record<string, (vs: unknown[], how: How) => unknown> = {
  text: (vs) => first(vs, text),
  number: (vs) => first(vs, (v) => Number(v) || text(v)),
  flag: (vs) => vs.some(Boolean),
  micros: (vs) => first(vs, (v) => (typeof v === "number" && v > 0 ? new Date(v / 1000).toISOString() : "")),
  names: ([v]) => { const l = list(v).map((x) => text(get(x, "name") ?? x)).filter(Boolean); return l.length ? l : undefined; },
  every: ([v]) => (list(v).length ? list(v).every((x) => x?.isChecked === true) : undefined),
  /** One signed amount, or what came in less what went out. */
  money: ([net, ...flows], how) => {
    const wrote = (net != null ? [net] : flows).map((v) => text(v).trim()), read = wrote.map((v) => (v ? parseNumber(v, { money: true, ...how }) : 0));
    return read.includes(null) ? new Unread(wrote.filter(Boolean).join(" / ")) : net != null ? read[0] : Math.round((read[0]! - read[1]!) * 1e9) / 1e9;
  },
};

const records = (json: Layout | undefined, s: string): Rec[] => {
  if (!json) return parseCsvRows(s);
  const root: unknown = JSON.parse(s);
  return (Array.isArray(root) ? root : json.in ? list(get(root, json.in)) : [root]).filter((r) => r && typeof r === "object");
};

/** The rows of a source's file: JSON where the source has it and the file starts as JSON does (or it has nothing else), else CSV. */
export function readRows(source: string, file: string, locale?: string): ImportRow[] {
  const src = TABLE.find((t) => t.id === source)!, s = file.replace(/^\uFEFF/, "").trimStart(), json = src.json && (!src.csv || /^[[{]/.test(s)) ? src.json : undefined, how = json ?? src.csv!;
  const read = records(json, s).map((raw) => ({ raw, r: json ? raw : Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase(), v])) })), named = new Set(read.flatMap(({ r }) => Object.keys(r)));
  const all = read.filter(({ r }) => !(how.skip && r[how.skip]) && (!how.needs || text(r[how.needs]).trim()) && Object.entries(how.only ?? {}).every(([k, v]) => !named.has(k) || text(r[k]).toLowerCase() === v));
  const sums = Object.values(how.row).filter(([rule]) => rule === "money").flatMap(([, ...paths]) => paths), decimal = decimalMark(all.flatMap(({ r }) => sums.map((p) => get(r, p)))); // one file is read one way
  return all.map(({ raw, r }) => {
    const row: ImportRow = { [Object.keys(how.row)[0]!]: "" };
    for (const [field, [rule, ...paths]] of Object.entries(how.row)) {
      const v = RULES[rule!]!(paths.map((p) => get(r, p)), { decimal, locale });
      if (v instanceof Unread) { row[field] = v.wrote; row.$unread = [field]; } else if (v !== undefined) row[field] = v;
    }
    return how.raw ? { ...row, $raw: raw } : row;
  });
}
