import type { Listing } from "../../utopia/device";
import { CATEGORIES, categoryOf, type Category } from "../../utopia/package";

/**
 * Discover's ordering, kept apart from the screen so it can be tested. The published index adds two things to each
 * listing's `utopia`: `score` (0 to 100, scripts/score.mts) and `updated` (when its file last changed, Unix seconds).
 * Any other source may have neither, or no category: those read as 0, 0 and "Other", never as an error.
 */
export type Entry = { p: Listing; cat: Category | "Other"; score: number; updated: number; name: string; text: string };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const byName = new Intl.Collator().compare; // one collator: localeCompare per pair is slow over 1,000 apps

export const entry = (p: Listing): Entry => {
  const u = p.utopia as { score?: unknown; updated?: unknown }, name = String(p.name ?? p.utopia.id);
  return { p, cat: categoryOf(p), score: num(u.score), updated: num(u.updated), name, text: `${name} ${p.description ?? ""}`.toLowerCase() };
};

/** Best first: score, then name. */
export const rank = (ps: Listing[]): Entry[] => ps.map(entry).sort((a, b) => b.score - a.score || byName(a.name, b.name));

/** Name or description contains the words, in any category. */
export const search = (es: Entry[], q: string) => {
  const s = q.trim().toLowerCase();
  return s ? es.filter((e) => e.text.includes(s)) : es;
};

/** The chips with their counts: All, the 13 categories, and Other only when something lands there. */
export const chips = (es: Entry[]): [name: Category | "All" | "Other", count: number][] => {
  const n = new Map<string, number>();
  for (const e of es) n.set(e.cat, (n.get(e.cat) ?? 0) + 1);
  return [["All", es.length], ...CATEGORIES.map((k) => [k, n.get(k) ?? 0] as [Category, number]), ...(n.get("Other") ? [["Other", n.get("Other")!] as ["Other", number]] : [])];
};

/**
 * New and updated: the most recently changed, newest first. A date most of them share is a bulk change (the first import,
 * a reformat, a shallow clone that dates every file alike), not news: those are left out, so with no dates there's no row.
 */
export const fresh = (es: Entry[], max = 12) => {
  const dated = es.filter((e) => e.updated > 0), n = new Map<number, number>();
  for (const e of dated) n.set(e.updated, (n.get(e.updated) ?? 0) + 1);
  const bulk = [...n].find(([, k]) => k * 2 > dated.length)?.[0];
  return dated.filter((e) => e.updated !== bulk).sort((a, b) => b.updated - a.updated || b.score - a.score || byName(a.name, b.name)).slice(0, max);
};
