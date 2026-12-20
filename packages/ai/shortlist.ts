// Deterministic family shortlist: rank the families by how many of the description's words (idf-weighted) their variants use, so the model
// picks among 3 + "none" instead of all of them. No model, no embeddings. Zero overlap = no signal = the full list.
import { families } from "./family";
import { words } from "./family.words.gen";

const STOP = new Set("the and for with that this your you are app apps make made track log keep list want need into from about each all any has have can its one per not but how what when who".split(" "));
export const tokens = (s: string) => [...new Set((s.toLowerCase().replace(/\bspent\b/g, "spend").match(/[a-z]{3,}/g) ?? []).map((w) => w.replace(/(ing|es|s)$/, "")).filter((w) => w.length > 2 && !STOP.has(w)))];

const variantTokens = new Map<string, Set<string>>(); // the words are generated and static: tokenize each variant once, not once per call
const tokensOf = (f: string, id: string, w: string) => { const k = `${f}\0${id}`; let t = variantTokens.get(k); if (!t) variantTokens.set(k, (t = new Set(tokens(w + " " + f)))); return t; };

/** `skip` leaves one variant out (the eval scores a known app without its own entry). */
export function shortlist(description: string, k = 3, skip?: string, fams = families()): string[] {
  // a family's weight for a word is the share of its variants that use it, so a family of hundreds of apps does not win by size alone
  const vs = fams.map((f) => Object.entries(words[f] ?? {}).filter(([id]) => id !== skip).map(([id, w]) => tokensOf(f, id, w)));
  const q = tokens(description), docs = vs.map((v, i) => new Set([...v.flatMap((x) => [...x]), ...tokens(fams[i])]));
  const all = vs.flat(), idf = (w: string) => Math.log(1 + all.length / (1 + all.filter((x) => x.has(w)).length)); // rare across ALL variants = a real signal; "track" is in hundreds
  const score = fams.map((_, f) => q.reduce((a, w) => a + (docs[f].has(w) ? idf(w) * ((vs[f].filter((x) => x.has(w)).length || 1) / (vs[f].length || 1)) ** 0.5 : 0), 0));
  const order = fams.map((f, i) => [f, score[i]] as const).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return order[0][1] === 0 ? fams : order.slice(0, k).map((x) => x[0]);
}
