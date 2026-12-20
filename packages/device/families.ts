// App families: the catalog's apps grouped by what they are for, so Discover can group results, an app can offer "Other ways to use this",
// and "Create new app" can start from a template. A family is found from the app's id and name (no new key in app files).
// The first family whose words match wins, so the order below is the tie-break.

export type Family = { id: string; label: string; icon: string; words: RegExp };

import data from "./families.json";
export const FAMILIES: Family[] = data.families.map((f) => ({ ...f, words: new RegExp(f.words) })); // families.json: id, label, icon, word regex source

export const OTHER: Family = { id: "other", label: "More apps", icon: "apps", words: /^$/ };

type Named = { name: string; utopia: { id: string; category?: string } };
/** The words a family looks at: the app's id and name, hyphens and all. */
const words = (p: Named) => `${p.utopia.id} ${p.name}`.toLowerCase();
/** Where an app whose name says nothing lands: by its catalog category. */
const BY_CATEGORY: Record<string, string> = data.byCategory;
/** Which family an app belongs to: by the words in its id and name, else by its category; `other` when nothing fits. */
export const familyOf = (p: Named): Family => FAMILIES.find((f) => f.words.test(words(p))) ?? familyById(BY_CATEGORY[p.utopia.category ?? ""] ?? "") ?? OTHER;
export const familyById = (id: string): Family | undefined => [...FAMILIES, OTHER].find((f) => f.id === id);

/** Apps grouped by family, in the families' order, then `other`; empty families left out. */
export function byFamily<T extends Named>(apps: T[]): { family: Family; apps: T[] }[] {
  const map = new Map<string, T[]>();
  for (const a of apps) (map.get(familyOf(a).id) ?? map.set(familyOf(a).id, []).get(familyOf(a).id)!).push(a);
  return [...FAMILIES, OTHER].flatMap((family) => (map.has(family.id) ? [{ family, apps: map.get(family.id)! }] : []));
}

/**
 * The ways to use one app: its relatives of the same base. The base and every preset that extends it, so any of them shows the others.
 * `presets` maps a preset's id to the id it extends (the catalog's apps/presets files).
 */
export function waysOf<T extends { utopia: { id: string } }>(id: string, apps: T[], presets: Record<string, string>): T[] {
  const base = presets[id] ?? id;
  const ids = new Set([base, ...Object.keys(presets).filter((k) => presets[k] === base)]);
  return apps.filter((a) => ids.has(a.utopia.id) && a.utopia.id !== id).sort((a, b) => (a.utopia.id === base ? -1 : b.utopia.id === base ? 1 : a.utopia.id < b.utopia.id ? -1 : 1));
}
