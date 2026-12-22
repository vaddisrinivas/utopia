import type { UtopiaPackage } from "@utopia/runtime/package";
import { tell } from "@utopia/util/changes";
import starters from "./starters.json";

/** The starter apps are 800 KB of JSON: they load as their own chunk (PERF2), after the layout starts, not inside the entry bundle. */
let loading: Promise<UtopiaPackage[]> | undefined, loaded: UtopiaPackage[] = [];
export const loadStarters = () => (loading ??= import("@utopia/runtime/starters").then((m) => (setTimeout(tell), loaded = m.STARTERS))); // setTimeout: after the callers' installs, so the sidebar redraws with the apps
/** Sync readers (Consent.publisher): the starters once loaded, none before. */
export const startersNow = () => loaded;
export const STARTER_IDS: string[] = starters.ids; // starters.json; test/starters-load.test.ts keeps it equal to starters.ts
