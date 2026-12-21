// Plain-words problems with a spec: what is wrong and the fix, from the messages in packages/spec/vocabulary.json (keys stay stable so a translation can map them).
import vocab from "@utopia/spec/vocabulary.json";
import { families } from "./family";

/** The known name nearest to `w` (edit distance), for "did you mean". */
export const closest = (w: string, list: string[]): string => {
  const d = (a: string, b: string) => { const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + +(a[i - 1] !== b[j - 1])); return m[a.length][b.length]; };
  return [...list].sort((x, y) => d(w.toLowerCase(), x) - d(w.toLowerCase(), y))[0] ?? "";
};
const say = (code: keyof typeof vocab.messages, v: Record<string, unknown> = {}) => vocab.messages[code].replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
type Raw = { family?: unknown; id?: unknown; color?: unknown; kind?: unknown; items?: unknown; fields?: { key?: unknown; type?: unknown; options?: unknown; min?: unknown; max?: unknown }[]; seed?: unknown[][] };

/** Every problem in a parsed (not yet validated) spec, in words a model or a person can act on. Empty = fine. */
export function explainSpec(spec: unknown): string[] {
  const s = (spec ?? {}) as Raw, out: string[] = [], fams = families();
  if (s.family === "none") return [];
  if (typeof s.family !== "string" || !["none", ...fams].includes(s.family)) out.push(say("badFamily", { family: s.family, families: fams.join(", "), closest: closest(String(s.family ?? ""), fams) }));
  if (typeof s.id === "string" && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.id)) out.push(say("badId", { id: s.id }));
  if (typeof s.color === "string" && !/^#[0-9a-fA-F]{6}$/.test(s.color)) out.push(say("badColor", { color: s.color }));
  if (typeof s.kind === "string" && !vocab.kinds.includes(s.kind)) out.push(say("badKind", { kind: s.kind, kinds: vocab.kinds.join(", ") }));
  const f = Array.isArray(s.fields) ? s.fields : [];
  if (!f.length) return [...out, say("noFields")];
  if (!f.some((x) => x.type === "text")) out.push(say("noText", { items: s.items || "entries" }));
  const seen = new Set<unknown>();
  for (const x of f) {
    if (typeof x.key === "string" && !/^[a-z][A-Za-z0-9]*$/.test(x.key)) out.push(say("badKey", { key: x.key }));
    if (seen.has(x.key)) out.push(say("dupKey", { key: x.key })); seen.add(x.key);
    if (!vocab.fieldTypes.includes(x.type as string)) out.push(say("badType", { key: x.key, type: x.type, types: vocab.fieldTypes.join(", ") }));
    if (x.type === "choice") { const n = Array.isArray(x.options) ? x.options.length : 0; if (!n) out.push(say("choiceNoOptions", { key: x.key })); else if (n === 1) out.push(say("choiceOneOption", { key: x.key })); }
    if (typeof x.min === "number" && typeof x.max === "number" && x.min > x.max) out.push(say("rangeOrder", { key: x.key, min: x.min, max: x.max }));
  }
  (s.seed ?? []).forEach((r, i) => { if (Array.isArray(r) && r.length !== f.length) out.push(say("seedWidth", { row: i + 1, got: r.length, want: f.length })); });
  return out;
}
export { say };
