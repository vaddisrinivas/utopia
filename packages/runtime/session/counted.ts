import { isObj } from "@utopia/util/obj";

/**
 * Test builds of 2.8.8 kept beside a tapped number what each start of Utopia had added: `$+<field> <start>`, and `$=<field>` the sums a typed number had seen; no release did.
 * In app data the number is the finished one, so those keys are only left out. In a sync store it was less the sums, or `{$n, s}` (crdt.ts `finish`). Nothing writes any of it now.
 */
export const isSum = (k: string) => /^\$\+.+ \w+$/.test(k);
const isMark = (k: string, v: unknown) => (isSum(k) ? typeof v === "number" : k.startsWith("$=") && isObj(v) && Object.values(v).every((n) => typeof n === "number"));
/** The field a sum belongs to, and the start that wrote it. */
export const fieldOf = (k: string) => k.slice(2, k.lastIndexOf(" "));
export const startOf = (k: string) => k.slice(k.lastIndexOf(" ") + 1);
type Held = { $n: number; s: Record<string, number> };
const isHeld = (v: unknown): v is Held => isObj(v) && typeof v.$n === "number" && isObj(v.s);
/** Whether a JSON text may hold any of it: a quick look, before it is read for it. */
export const hasCounts = (text: string | null | undefined) => !!text && /"\$[+=]|\{"\$n":/.test(text);
/** Data without it: only the finished numbers. */
export const plain = <T>(v: T): T => (Array.isArray(v) ? v.map(plain) : isHeld(v) ? v.$n : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => !isMark(k, x)).map(([k, x]) => [k, plain(x)])) : v) as T;
/** A JSON text read without it. */
export const readText = <T>(text: string): T => (hasCounts(text) ? plain(JSON.parse(text)) : JSON.parse(text)) as T;
/** A number cell with what each start added to it since it was typed. */
export function totalOf(v: unknown, sums: [start: string, sum: number][]): unknown {
  const n = plain(v), seen = isHeld(v) ? v.s : {};
  return typeof n === "number" ? Number(sums.reduce((m, [k, x]) => m + x - (seen[k] ?? 0), n).toPrecision(15)) : n; // 0.3 less 1 plus 1 is 0.3
}
