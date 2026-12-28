import { diffWordsWithSpace } from "diff";
import { isLocked, isSealed, isShut, toStore, unseal } from "./applock";
import { smallAI } from "@utopia/ai/brain";
import { aiClosed } from "@utopia/ai/ai";
import { pairOf, type Conflict } from "@utopia/runtime/session/crdt";
import { moved } from "@utopia/blocks/bank";
import { library } from "@utopia/util/libraryPort";
import { hasLocked } from "@utopia/runtime/shut";
import { extractJson } from "@utopia/ai/extract";
import { UserError, w } from "@utopia/util/say";
import { isObj } from "@utopia/util/obj";
import { parseJson, same } from "@utopia/util/json";

/**
 * Showing two versions of one record, and the ways a person settles them (crdt.ts keeps both; device.ts `settle` writes the choice).
 * Field by field: text gets word-level marks (the words only one side has, **bold**, so nothing relies on colour), numbers, dates and other values are shown plain.
 * A locked app's versions are sealed like all its data: they open only while the app is unlocked, and the AI is never offered for them.
 */
type Json = unknown;
export type Field = { label: string; keep: string; other: string };
/** `locked`: the app is shut, nothing can be shown yet. `same`: both versions say the same (a locked app sealed twice). */
export type View = { locked?: boolean; same?: boolean; fields: Field[] };

/** A version as text: strings as they are, everything else compact JSON; undefined is a delete. */
const show = (v: Json, gone: boolean) => (gone || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));
/** Fields that differ, one per changed key (objects are walked two levels down; everything else is one field). */
function walk(a: Json, b: Json, label = "", depth = 0, out: [string, Json, Json][] = []) {
  if (isObj(a) && isObj(b) && depth < 2) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) walk(a[k], b[k], label ? `${label} › ${k}` : k, depth + 1, out);
  } else if (!same(a, b)) out.push([label, a, b]);
  return out;
}
/** What the app adds to the stored number a question is about before it shows it: what was moved since (blocks/bank.ts `moved`). */
function addedTo(c: Conflict): number {
  const [top, , list, at] = c.row ? parseJson<unknown[]>(c.row) : [], data = library.data(c.app) as Record<string, unknown> | undefined, of = new Map<string, number>();
  if (top !== "data" || !Array.isArray(at) || !data) return 0;
  const from = (v: unknown): unknown => (!isObj(v) ? undefined : v["@call"] === "moved" && isObj(v.args) ? from(v.args.list) : v["@path"]);
  const look = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(look);
    if (!isObj(v)) return;
    const a = v["@call"] === "moved" && isObj(v.args) ? v.args : undefined, rows = a && data[String(from(a.rows)).slice(1)], amount = a?.amount as string | undefined;
    if (a && a.field === c.cell && from(a.list) === `/${list}` && Array.isArray(rows)) of.set(`${from(a.rows)} ${amount}`, moved({ list: [{ id: at[0], n: 0 }], field: "n", rows, amount: amount ?? "amount" })[0]!.n as number);
    Object.values(v).forEach(look);
  };
  look(library.get(c.app)?.utopia.computed);
  return [...of.values()].reduce((n, x) => n + x, 0);
}
const plus = (v: Json, n: number) => (typeof v === "number" && n ? Math.round((v + n) * 1e4) / 1e4 : v);
/** The question with its numbers as the app shows them, not as it stores them: with what was moved since, and a count without its running number ("12 (2)", bank.ts `recount`). */
function asShown(c: Conflict): Conflict {
  const n = typeof c.keep === "number" || typeof c.other === "number" ? addedTo(c) : 0, to = (v: Json) => (c.cell === "counted" && typeof v === "string" ? v.replace(/^(\S+) \(\d+\)$/, "$1") : plus(v, n));
  return { ...c, keep: to(c.keep), other: to(c.other) };
}
/** Both versions of a conflict, opened (a locked app's need it unlocked), as fields. */
export function compare(c: Conflict): View {
  if (isShut(c.app)) return { locked: true, fields: [] }; // versions from before the lock are plain: hidden all the same
  let a = c.keep, b = c.other;
  if (isSealed(a) || isSealed(b)) {
    try {
      a = isSealed(a) ? unseal(c.app, a) : a;
      b = isSealed(b) ? unseal(c.app, b) : b;
    } catch {
      return { locked: true, fields: [] };
    }
  }
  ({ keep: a, other: b } = asShown({ ...c, keep: a, other: b }));
  if (same(a, b) && !!c.keepGone === !!c.gone) return { same: true, fields: [] };
  const fields = walk(c.keepGone ? undefined : a, c.gone ? undefined : b).map(([label, x, y]) => ({ label, keep: show(x, false), other: show(y, false) }));
  return { fields: fields.length ? fields : [{ label: "", keep: show(a, !!c.keepGone), other: show(b, !!c.gone) }] };
}

/** Markdown-safe text: every ASCII punctuation mark escaped, so a record's words never become formatting or links. */
const esc = (t: string) => t.replace(/[!-/:-@[-`{-~]/g, "\\$&");
const LETTER = /[^\s\p{P}\p{S}]/u;
/** `t` in bold, the spaces around it outside. Markdown reads `a**-b` and `b-**a` as text, so a punctuation mark that would stand between the bold's mark and a letter stays outside too. */
const bold = (t: string, before = "", after = "") => {
  const at = LETTER.test(before) && !/^\s/.test(t) ? /^[\p{P}\p{S}]*/u : /^\s*/, to = LETTER.test(after) && !/\s$/.test(t) ? /[\p{P}\p{S}]*$/u : /\s*$/;
  const a = at.exec(t)![0], rest = t.slice(a.length), z = to.exec(rest)![0], mid = rest.slice(0, rest.length - z.length);
  return esc(a) + (mid && `**${esc(mid)}**`) + esc(z);
};
const PLAIN = /^(?:-?\d+(?:[.,]\d+)?|\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+Z?)?|true|false)$/;
/**
 * The two sides of a field as markdown, with the words only that side has in **bold** (text only: a number, a date or a yes/no is shown as it is).
 * An empty side is a delete: "(nothing)".
 */
export function marked(keep: string, other: string, none = "(nothing)"): [string, string] {
  if (!keep || !other || PLAIN.test(keep) || PLAIN.test(other)) return [keep ? esc(keep) : none, other ? esc(other) : none];
  const parts = diffWordsWithSpace(other, keep);
  const side = (gone: "added" | "removed") => {
    const mine = parts.filter((p) => !p[gone]);
    return mine.map((p, i) => (p.added || p.removed ? bold(p.value, mine[i - 1]?.value.at(-1), mine[i + 1]?.value[0]) : esc(p.value))).join("");
  };
  return [side("removed"), side("added")];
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
  ({ keep: a, other: b } = asShown({ ...c, keep: a, other: b }));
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
  if (typeof v === "number") v = plus(v, -addedTo(c));
  return isSealed(plain) || isSealed(c.other) ? toStore(c.app, v) : v;
}

const SYSTEM = 'You merge two versions of one record from a person\'s app that two of their devices changed at the same time. Combine them so nothing either one added is lost, keeping each one\'s wording. Reply with JSON only: {"merged": <the merged value, the same shape as the versions>}. If they cannot be combined, choose the better one as it is.';
/** Asks the person's own assistant (the one they set up; nothing new is contacted) for a merge of the two versions, and only of these two. Returns the proposal as text for the Combine box. Never applied here. */
export async function propose(c: Conflict): Promise<string> {
  if (isLocked(c.app) || isSealed(c.keep) || isSealed(c.other)) throw new Error(w("A locked app's data is never sent to an AI"));
  const [, list, id] = c.path.split("/"), rows = library.data(c.app)?.[list ?? ""]; // the entry, or what either version of it says
  if (hasLocked(c.app, { l: [...(Array.isArray(rows) ? (rows as { id?: unknown }[]).filter((r) => String(r?.id) === id) : []), c.keep, c.other] })) throw new UserError("A locked entry is never sent to an AI");
  if (aiClosed(c.app)) throw new UserError("AI is turned off for this app by whoever manages this device");
  const ai = smallAI(JSON.stringify([c.keep, c.other]).length);
  if (!ai) throw new Error(w("Set up an AI first (Settings → AI)"));
  const { keep, other } = asShown(c), a = c.keepGone ? "(deleted)" : JSON.stringify(keep), b = c.gone ? "(deleted)" : JSON.stringify(other);
  const got = extractJson(await ai.reply([{ role: "user", content: `Version A:\n${a}\n\nVersion B:\n${b}` }], "low", SYSTEM)) as { merged?: Json } | null;
  if (!got || !("merged" in got)) throw new Error(w("The AI's answer was not a merge"));
  return typeof got.merged === "string" ? got.merged : JSON.stringify(got.merged, null, 2);
}

/** Conflicts of one record (same app and row, or the record crdt.ts settles whole; each differing field is its own conflict). An older row with no cell stands alone. */
export const recordOf = (c: Conflict) => (c.row !== undefined ? `${c.app}\0${(c as { g?: string }).g ?? c.row}` : c.id ?? c.path);
/** A record's `id` is held so it settles whole, but it is no field a person chooses: left out beside any other. The same two versions asked about again are one question (crdt.ts settles them together). */
export function shown(of: Conflict[]): Conflict[] {
  const seen = new Set<string | undefined>(), once = of.filter((c) => { const k = c.row === undefined ? c.id : `${c.row}\0${c.cell}\0${pairOf(c)}`; return !seen.has(k) && seen.add(k); });
  return once.some((c) => c.cell !== "id") ? once.filter((c) => c.cell !== "id") : once;
}
/** Conflicts grouped per record, in the order of their first appearance. */
export function byRecord(list: Conflict[]): Conflict[][] {
  const out = new Map<string, Conflict[]>();
  for (const c of list) out.set(recordOf(c), [...(out.get(recordOf(c)) ?? []), c]);
  return [...out.values()].map(shown);
}
/** The field a conflict is about: the last part of its path. */
export const fieldOf = (c: Conflict) => (c.row !== undefined ? c.path.split("/").pop() ?? c.path : "");
