// A generated app or edit never replaces a working one on its own: preview → validate → explain → approve → recover.
// `review` is validate + explain (check() problems, what changed in words, what it newly asks for); `apply` is the only way in, after the
// person approved: it keeps the old version in History first, whether or not the app's rev moved. `undoEdit` is the one-tap way back.
import { changes } from "@utopia/runtime/about";
import { library } from "@utopia/util/libraryPort";
import { type UtopiaPackage, check, extraAsks } from "@utopia/runtime/package";

export const WHY = "Before an AI edit";
export type Review = { problems: string[]; changes: string[]; asks: string[]; replaces: boolean };

/** What to show before approving: problems check() found, the changes in words, new permissions/hosts/data it asks for, and whether it replaces an installed app. */
export function review(next: UtopiaPackage, base?: UtopiaPackage): Review {
  const was = base ?? library.get(next.utopia.id) ?? undefined, ex = extraAsks(was?.utopia ?? {}, next.utopia);
  return {
    problems: check(next, false, true), // an AI edit is in the runtime's own shape
    changes: was ? changes(was, next) : [],
    asks: Object.entries(ex).flatMap(([k, l]) => l.map((x) => `${k}: ${x}`)),
    replaces: !!library.get(next.utopia.id),
  };
}

/** Installs what the person approved. Refuses a package with problems; keeps the replaced version (and its data) first. */
export function apply(next: UtopiaPackage, approved: boolean): void {
  if (!approved) throw new Error("Not approved: nothing was changed.");
  const r = review(next);
  if (r.problems.length) throw new Error(`Not installed: ${r.problems[0]}`);
  if (r.replaces) library.keep(next.utopia.id, WHY);
  library.install(next, "");
}

/** A free id for a new app, so a generated one never lands on an installed app's id. */
export function freshId(id: string): string {
  const taken = new Set(library.ids());
  let n = id, i = 2;
  while (taken.has(n)) n = `${id}-${i++}`;
  return n;
}

/** Puts the app (file and data) back as it was before the last AI edit. false: no such version kept. */
export function undoEdit(id: string): boolean {
  const k = library.history(id).find((h) => h.why === WHY);
  if (!k) return false;
  library.restore(id, k.at, true);
  return true;
}
