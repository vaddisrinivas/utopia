// The native boundary to the system's search (ADR 0169): Core Spotlight on iPhone, iPad and Mac. What it should hold is decided in
// packages/native/phoneSearch.ts; here are only the registered indexer and the person's switches, small enough to load at start.
// No react-native here: the Node tools reach this file through desktop.ts.
import type { OSItem } from "@utopia/runtime/search";
import { ls, readJson, writeJson } from "@utopia/util/store";

/** `set` replaces everything the system holds for Utopia; an empty list takes it all out. */
export type OSIndexer = { set(items: OSItem[]): unknown };
let indexer: OSIndexer | null = null;

/** A native build registers how to reach the index; passing null unregisters it. */
export const registerOSIndexer = (fn: OSIndexer | null) => void (indexer = fn);
/** An indexer is here (iPhone and iPad once phoneSearch.ts loaded, the Mac app once it answered). */
export const osSearchAvailable = () => !!indexer;

/** True when the system now holds exactly `items`. Never throws. */
export async function replaceOSIndex(items: OSItem[]): Promise<boolean> {
  if (!indexer) return false;
  try {
    await indexer.set(items);
    return true;
  } catch {
    return false; // a native failure must never break the app; the next pass tries again
  }
}

/** The switches, on this device only: `on` the apps, `held` what was last handed over. No key: every switch is off and nothing is held. */
export const PHONE_FIND = "utopia:phonefind";
/** Set once the Mac app has taken out what builds before 2.8.8 put into Spotlight unasked (desktop.ts). */
export const SWEPT = "utopia:phonefind-swept";
export type PhoneFind = { on: string[]; held?: string };
export const phoneFind = (): PhoneFind => readJson<PhoneFind>(PHONE_FIND, { on: [] });
export const savePhoneFind = (v: PhoneFind) => void (v.on.length || v.held ? writeJson(PHONE_FIND, v) : ls().removeItem(PHONE_FIND));
