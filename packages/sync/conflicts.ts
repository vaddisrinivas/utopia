import { diffWordsWithSpace } from "diff";
import { isSealed, toStore, unseal } from "./applock";
import { smallAI } from "@utopia/ai/brain";
import type { Conflict } from "@utopia/runtime/session/crdt";
import { extractJson } from "@utopia/ai/extract";
import { w } from "@utopia/util/say";

/**
 * Showing two versions of one record, and the ways a person settles them (crdt.ts keeps both; device.ts `settle` writes the choice).
 * Field by field: text gets word-level marks (the words only one side has, **bold**, so nothing relies on colour), numbers, dates and other values are shown plain.
 * A locked app's versions are sealed like all its data: they open only while the app is unlocked, and the AI is never offered for them.
 */
type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);
export type Field = { label: string; keep: string; other: string };
/** `locked`: the app is shut, nothing can be shown yet. `same`: both versions say the same (a locked app sealed twice). */
export type View = { locked?: boolean; same?: boolean; fields: Field[] };

/** A version as text: strings as they are, everything else compact JSON; undefined is a delete. */
const show = (v: Json, gone: boolean) => (gone || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
/** Fields that differ, one per changed key (objects are walked two levels down; everything else is one field). */
function walk(a: Json, b: Json, label = "", depth = 0, out: [string, Json, Json][] = []) {
  if (isObj(a) && isObj(b) && depth < 2) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) walk(a[k], b[k], label ? `${label} › ${k}` : k, depth + 1, out);
  } else if (!same(a, b)) out.push([label, a, b]);
  return out;
}
/** Both versions of a conflict, opened (a locked app's need it unlocked), as fields. */
export function compare(c: Conflict): View {
  let a = c.keep, b = c.other;
  if (isSealed(a) || isSealed(b)) {
    try {
      a = isSealed(a) ? unseal(c.app, a) : a;
      b = isSealed(b) ? unseal(c.app, b) : b;
    } catch {
      return { locked: true, fields: [] };
    }
  }
  if (same(a, b) && !!c.keepGone === !!c.gone) return { same: true, fields: [] };
  const fields = walk(c.keepGone ? undefined : a, c.gone ? undefined : b).map(([label, x, y]) => ({ label, keep: show(x, false), other: show(y, false) }));
  return { fields: fields.length ? fields : [{ label: "", keep: show(a, !!c.keepGone), other: show(b, !!c.gone) }] };
}

/** Markdown-safe text: every ASCII punctuation mark escaped, so a record's words never become formatting or links. */
const esc = (t: string) => t.replace(/[!-/:-@[-`{-~]/g, "\\$&");
const PLAIN = /^(?:-?\d+(?:[.,]\d+)?|\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?|true|false)$/;
/**
 * The two sides of a field as markdown, with the words only that side has in **bold** (text only: a number, a date or a yes/no is shown as it is).
 * An empty side is a delete: "(nothing)".
 */
export function marked(keep: string, other: string, none = "(nothing)"): [string, string] {
  if (!keep || !other || PLAIN.test(keep) || PLAIN.test(other)) return [keep ? esc(keep) : none, other ? esc(other) : none];
  let k = "", o = "";
  for (const p of diffWordsWithSpace(other, keep)) {
    const t = esc(p.value), bold = (s: string) => s.replace(/^(\s*)(\S[\s\S]*?)(\s*)$/, "$1**$2**$3"); // the marks hug the words, the spaces stay outside
    if (p.added) k += bold(t);
    else if (p.removed) o += bold(t);
    else (k += t), (o += t);
  }
  return [k, o];
}

/** The value a Combine starts from: both versions put together (an object keeps every field, this one winning a clash; lists keep every item; two texts, one under the other). */
export function draft(c: Conflict): string {
  let a = c.keep, b = c.other;
  try {
    a = isSealed(a) ? unseal(c.app, a) : a;
    b = isSealed(b) ? unseal(c.app, b) : b;
  } catch {
    return "";
  }
  const both = (x: Json, y: Json): Json => {
    if (x === undefined) return y;
    if (y === undefined || same(x, y)) return x;
    if (isObj(x) && isObj(y)) return Object.fromEntries([...new Set([...Object.keys(y), ...Object.keys(x)])].map((k) => [k, both(x[k], y[k])]));
    if (Array.isArray(x) && Array.isArray(y)) return [...x, ...y.filter((i) => !x.some((j) => same(i, j)))];
    if (typeof x === "string" && typeof y === "string") return x.includes(y) ? x : y.includes(x) ? y : `${x}\n${y}`;
    return x;
  };
  const v = both(c.keepGone ? undefined : a, c.gone ? undefined : b);
  return typeof v === "string" ? v : JSON.stringify(v ?? null, null, 2);
}
/** What a person typed (or the AI proposed) as the cell's value: text for a text field, JSON for anything else. A locked app's value is sealed again (it must be unlocked). */
export function value(c: Conflict, text: string): Json {
  const plain = c.keepGone ? c.other : c.keep ?? c.other;
  const sample = isSealed(plain) ? unseal(c.app, plain) : plain;
  let v: Json = text;
  if (typeof sample !== "string") {
    try { v = JSON.parse(text); } catch { throw new Error(w("That isn't valid JSON")); }
  }
  return isSealed(plain) || isSealed(c.other) ? toStore(c.app, v) : v;
}

const SYSTEM = 'You merge two versions of one record from a person\'s app that two of their devices changed at the same time. Combine them so nothing either one added is lost, keeping each one\'s wording. Reply with JSON only: {"merged": <the merged value, the same shape as the versions>}. If they cannot be combined, choose the better one as it is.';
/** Asks the person's own assistant (the one they set up; nothing new is contacted) for a merge of the two versions, and only of these two. Returns the proposal as text for the Combine box. Never applied here. */
export async function propose(c: Conflict): Promise<string> {
  if (isSealed(c.keep) || isSealed(c.other)) throw new Error(w("A locked app's data is never sent to an AI"));
  const ai = smallAI(JSON.stringify([c.keep, c.other]).length);
  if (!ai) throw new Error(w("Set up an AI first (Settings → AI)"));
  const a = c.keepGone ? "(deleted)" : JSON.stringify(c.keep), b = c.gone ? "(deleted)" : JSON.stringify(c.other);
  const got = extractJson(await ai.reply([{ role: "user", content: `Version A:\n${a}\n\nVersion B:\n${b}` }], "low", SYSTEM)) as { merged?: Json } | null;
  if (!got || !("merged" in got)) throw new Error(w("The AI's answer was not a merge"));
  return typeof got.merged === "string" ? got.merged : JSON.stringify(got.merged, null, 2);
}

/** Conflicts of one record (same app and row; each differing field is its own conflict). An older row with no cell stands alone. */
export const recordOf = (c: Conflict) => (c.row !== undefined ? `${c.app}\0${c.row}` : c.id ?? c.path);
/** Conflicts grouped per record, in the order of their first appearance. */
export function byRecord(list: Conflict[]): Conflict[][] {
  const out = new Map<string, Conflict[]>();
  for (const c of list) out.set(recordOf(c), [...(out.get(recordOf(c)) ?? []), c]);
  return [...out.values()];
}
/** The field a conflict is about: the last part of its path. */
export const fieldOf = (c: Conflict) => (c.row !== undefined ? c.path.split("/").pop() ?? c.path : "");
