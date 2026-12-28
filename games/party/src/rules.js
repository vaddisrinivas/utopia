// Odd Pack's rules, pure: no DOM, no clock, no network. Each round every player secretly picks one of four answers; the answer fewest people chose (but at least one) pays most.
/** A small seeded generator (mulberry32): the same seed deals the same game. */
export const rng = (seed) => () => ((seed = (seed + 0x6d2b79f5) | 0), (((t) => ((t ^ (t >>> 14)) >>> 0) / 4294967296)(Math.imul(seed ^ (seed >>> 15), 1 | seed))));
/** The prompts for `rounds` rounds, shuffled by `seed`, none repeated until all have been used. */
export function deal(prompts, rounds, seed) {
  const r = rng(seed), a = prompts.map((_, i) => i);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return Array.from({ length: rounds }, (_, i) => a[i % a.length]);
}
/** Votes per option (a length-4 list) from `{ playerId: optionIndex }`. */
export const count = (picks, n = 4) => { const c = Array(n).fill(0); for (const v of Object.values(picks)) if (v >= 0 && v < n) c[v]++; return c; };
/** Points for one option's voters: 3 for the odd one out (fewest, at least one), 0 for the most popular, 1 between. Everyone on one option (the herd) gets 0; a perfect split (every used option equal) gets 1 each. */
export function pay(counts) {
  const used = counts.filter((n) => n > 0), lo = Math.min(...used), hi = Math.max(...used);
  return counts.map((n) => (n === 0 || used.length === 1 ? 0 : lo === hi ? 1 : n === lo ? 3 : n === hi ? 0 : 1));
}
/** Totals after a round: `scores` plus this round's points for every player who picked. */
export function settle(scores, picks, counts = count(picks)) {
  const p = pay(counts), out = { ...scores };
  for (const [id, v] of Object.entries(picks)) out[id] = (out[id] ?? 0) + (p[v] ?? 0);
  return out;
}
/** Highest first, ties by name. */
export const standings = (scores, names) => Object.keys(names).map((id) => ({ id, name: names[id], pts: scores[id] ?? 0 })).sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
/** Everyone with the most points: a tie has more than one winner. */
export const winners = (rows) => rows.filter((r) => r.pts === rows[0].pts);
