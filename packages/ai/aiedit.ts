// A generated app or edit never replaces a working one on its own: preview → validate → explain → approve → recover.
// `review` is validate + explain (check() problems, what changed in words, what it newly asks for); `apply` is the only way in, after the
// person approved: it keeps the old version in History first, whether or not the app's rev moved. `undoEdit` is the one-tap way back.
import { changes } from "@utopia/runtime/about";
import { library, noFit } from "@utopia/util/libraryPort";
import { UserError } from "@utopia/util/say";
import { type UtopiaPackage, check, dataVersionOf, extraAsks, migrationWarnings } from "@utopia/runtime/package";

export const WHY = "Before an AI edit";
export type Review = { problems: string[]; changes: string[]; asks: string[]; replaces: boolean };

/** What to show before approving: problems check() found, the changes in words, new permissions/hosts/data it asks for, and whether it replaces an installed app. */
export function review(next: UtopiaPackage, base?: UtopiaPackage): Review {
  const was = base ?? library.get(next.utopia.id) ?? undefined, ex = extraAsks(was?.utopia ?? {}, next.utopia);
  return {
    problems: [...check(next, false, true), ...(was ? migrationWarnings({ p: next } as never, was.utopia) : [])], // an AI edit is in the runtime's own shape; an update step that can't run is never taken in quietly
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
  library.install({ ...next, utopia: { ...next.utopia, ...numbered(next) } }, "");
}
/**
 * The data version an edit goes in with. Forgotten: the one the app has, as its data has that form. A first number, over data that already has one: its new steps
 * are counted on from there, else they would never run; steps that ran on this data (in the app or its History, up to the data's number: an undone edit's is above it) keep their place and don't run again.
 * `pasted`: a whole file from elsewhere, whose steps may have run on this data before. It is never counted on: at the data's own number it goes in only with steps known here.
 */
export function numbered(next: UtopiaPackage, pasted = false): Partial<UtopiaPackage["utopia"]> {
  const id = next.utopia.id, had = library.get(id)?.utopia, { dataVersion = 0, migrations } = had ?? {}, n = dataVersionOf(next), at = Number(library.data(id)?.$version) || 0;
  if (dataVersion > n) return pasted && n ? {} : { dataVersion, migrations };
  return dataVersion || !n || n > at ? {} : countedOn(next, had, at, pasted);
}
/** A first number, no higher than the data's own (`at`): the steps that never ran on this data are the ones to count on from there. */
function countedOn(next: UtopiaPackage, had: UtopiaPackage["utopia"] | undefined, at: number, pasted: boolean): Partial<UtopiaPackage["utopia"]> {
  const id = next.utopia.id;
  const ran = new Set([had, ...library.history(id).map((h) => h.pkg.utopia)].flatMap((u) => Object.entries(u?.migrations ?? {}).flatMap(([k, ops]) => (Number(k) <= at ? [JSON.stringify(ops)] : []))));
  const steps = Object.entries(next.utopia.migrations ?? {}), fresh = steps.filter(([, ops]) => !ran.has(JSON.stringify(ops)));
  if (pasted && dataVersionOf(next) === at && fresh.length) throw new UserError(noFit(next.name));
  if (pasted) return {};
  return { dataVersion: at + fresh.length, migrations: Object.fromEntries([...steps.filter((x) => !fresh.includes(x)), ...fresh.map(([, ops], i) => [at + 1 + i, ops])]) };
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
