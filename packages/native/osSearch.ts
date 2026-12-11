// The native boundary that offers the search index to the OS: iOS Core Spotlight, Android on-device app search.
// The payload is built in src/utopia/search.ts (osItems) so it stays pure and unit-testable; this file only hands it
// to a native indexer. None is linked in a worktree (no android/, ios/), so it is a no-op until the phone builds
// (P17 iOS, P18 Android) register one with registerOSIndexer. That keeps this compile-ready everywhere.
import { Platform } from "react-native";
import type { OSItem } from "../../src/utopia/search";

export type OSIndexer = { set(items: OSItem[]): void | Promise<void>; clear?(): void | Promise<void> };
let indexer: OSIndexer | null = null;

/** A native build registers how to reach Core Spotlight / AppSearch; passing null unregisters it. */
export const registerOSIndexer = (fn: OSIndexer | null) => void (indexer = fn);
/** Only iOS and Android can take the index; the web (and tests) can't. */
export const osSearchAvailable = () => (Platform.OS === "ios" || Platform.OS === "android") && !!indexer;

/** Hand the whole index to the OS; resolves how many items were offered (0 where unavailable). Never throws. */
export async function publishOSIndex(items: OSItem[]): Promise<number> {
  if (!osSearchAvailable()) return 0;
  try {
    await indexer!.set(items);
    return items.length;
  } catch {
    return 0; // a native failure must never break search in the app
  }
}

/** Drop everything the OS holds for this app (e.g. on sign-out or a full wipe). */
export async function clearOSIndex(): Promise<void> {
  try {
    await indexer?.clear?.();
  } catch {
    /* best effort */
  }
}
