// Which apps get an exact golden, and a full jsdom smoke: the flagship fifty (docs/research/flagship.md) plus the first app of each id-prefix family
// (hearth-*, plant-*, …). Every other app is held to invariants (a shared validator pass), not a 9.9 MB snapshot. Moved here from per-app loops (ADR 0059, lane L04).
import { existsSync, readFileSync } from "node:fs";

export const flagshipIds = (): string[] => {
  const doc = existsSync("docs/research/flagship.md") ? readFileSync("docs/research/flagship.md", "utf8") : "";
  return [...doc.matchAll(/^\| [^|]+ \| [^|]+ \| apps\/([^|]+)\.utopia\.json \|/gm)].map((m) => m[1]);
};
/** Ids that get the full treatment: flagships, then the first (by id) of every family of 3+ apps that share an id prefix. */
export function exactIds(all: readonly string[]): Set<string> {
  const out = new Set(flagshipIds().filter((i) => all.includes(i))), fam = new Map<string, string[]>();
  for (const id of [...all].sort()) fam.set(id.split("-")[0], [...(fam.get(id.split("-")[0]) ?? []), id]);
  for (const ids of fam.values()) if (ids.length >= 3) out.add(ids[0]);
  return out;
}

/** Every component type a package's screens use. */
export const componentTypes = (pkg: { messages: readonly object[] }): Set<string> =>
  new Set(pkg.messages.flatMap((m) => ("createSurface" in m ? (m as never as { createSurface: { components?: { component: string }[] } }).createSurface.components ?? [] : "updateComponents" in m ? (m as never as { updateComponents: { components: { component: string }[] } }).updateComponents.components : []).map((c) => c.component)));
/** The rest of the apps, rendered in jsdom: each app that adds a component type none before it rendered (flagships and family firsts count first), plus every eighth by id. The headless walk in golden.test.ts covers all of them. */
export function renderSample(all: readonly { id: string; types: Set<string> }[], exact: Set<string>): Set<string> {
  const seen = new Set<string>(), out = new Set<string>(), by = [...all].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const a of by) if (exact.has(a.id)) a.types.forEach((t) => seen.add(t));
  by.forEach((a, i) => {
    if (exact.has(a.id)) return;
    const fresh = [...a.types].some((t) => !seen.has(t));
    if (fresh || i % 8 === 0) { out.add(a.id); a.types.forEach((t) => seen.add(t)); }
  });
  return out;
}
