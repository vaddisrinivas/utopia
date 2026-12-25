import type { UtopiaPackage } from "@utopia/runtime/package";
import { tell } from "@utopia/util/changes";
import { ls } from "@utopia/util/store";
import starters from "./starters.json";

/** The starter apps are 800 KB of JSON: they load as their own chunk (PERF2), after the layout starts, not inside the entry bundle. */
let loading: Promise<UtopiaPackage[]> | undefined, loaded: UtopiaPackage[] = [];
const pinned = (p: UtopiaPackage) => !!ls()?.getItem(`utopia:signer:${p.utopia.id}`); // installed from its publisher (device.ts): it updates from there, and the unsigned copy shipped here is refused over it
let kept: typeof import("@utopia/runtime/starters") | undefined;
export const loadStarters = () => {
  const fresh = !ls()?.getItem("utopia:apps"); // asked now: the callers install once this lands
  return (loading ??= import("@utopia/runtime/starters").then((m) => { kept = m; setTimeout(() => { m.noteKept(loaded); m.offerMissing(loaded, fresh); tell(); }); return (loaded = m.STARTERS); })) // setTimeout: after the callers' installs, so the sidebar redraws with the apps
    .then((all) => kept!.asKept(all.some(pinned) ? all.filter((p) => !pinned(p)) : all)); // the apps to install or update
};
/** Sync readers (Consent.publisher): the starters once loaded, none before. */
export const startersNow = () => loaded;
export const STARTER_IDS: string[] = starters.ids; // starters.json; test/starters-load.test.ts keeps it equal to starters.ts
