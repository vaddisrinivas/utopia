import { AppState } from "react-native";
import { library } from "@utopia/util/libraryPort";
import { since } from "@utopia/util/time";

/**
 * When a device takes in what others changed. Before this a device pulled only when Home came into focus, an app opened, or it had a change of its own, so a tab or
 * phone left open on an app never saw the other device's edit. Now it also syncs when the app or tab comes back to the front, when the network returns (the
 * changes that waited go), and now and then while in front. Each wake is cheap (a log pull of the deltas after the revision this device has) and rounds never
 * overlap or crowd each other: at most one runs, and one starts no sooner than `GAP` after the last.
 */
const GAP = 5_000, EVERY = 60_000;
let busy = false, last = 0;

/** One wake: syncs if sync is on and the last round wasn't just now. Quiet on failure (the state shows it: syncStatus.ts). Returns whether a round ran. */
export async function wake(now = Date.now()): Promise<boolean> {
  if (busy || since(last, now) < GAP || !(library.syncConfig() || library.folderAt())) return false;
  busy = true;
  last = now;
  try { await library.sync(); } catch { /* noted by sync() */ } finally { busy = false; }
  return true;
}

/** Starts the wake-ups; returns a function that stops them. */
export function startSyncWake(): () => void {
  const front = () => AppState.currentState === "active", go = () => void wake();
  const app = AppState.addEventListener("change", (s) => s === "active" && go());
  globalThis.addEventListener?.("online", go); // the web's network event; phones tell through AppState and the next tick
  const tick = setInterval(() => front() && go(), EVERY);
  return () => (app.remove(), globalThis.removeEventListener?.("online", go), clearInterval(tick));
}

/** For tests: forget the last round. */
export const reset = () => ((busy = false), (last = 0));
