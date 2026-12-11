// Always-on runner: tsx scripts/runner.mts
// Headless, self-hostable (the owner's Raspberry Pi — see packages/runner/README.md). It keeps a phone's background path running with no
// phone: app schedules come due, `when: connector` rules poll, `when: webhook` rules drain the relay, and firing rules push.
// It drives the device code (background.ts → flows.ts), never a copy of it. Config comes from env / a JSON file, empty by default.
import { loadConfig } from "../packages/runner/config";
import { makeRunner } from "../packages/runner/loop";
import { expoPush, pushNative } from "../packages/runner/push";
import { fileStore } from "../packages/runner/store";

const config = loadConfig();
const log = (l: string) => console.log(l);

// The headless store the device code reads and writes (storage.ts expects a synchronous globalThis.localStorage).
const store = fileStore(config.store);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });

// Push (N7): the tokens come from the synced snapshot (library.push, key `utopia:push`), so the runner reaches every phone that
// registered. expoPush POSTs to Expo's push service; with no token yet it logs. A token Expo says is gone is dropped from the
// store, so the next sync forgets it. pushNative adapts a firing rule's native("notify"|"speak") into one of these pushes.
const reg = (): Record<string, { platform: string; at: number }> => { try { return JSON.parse(store.getItem("utopia:push") ?? "{}"); } catch { return {}; } };
const push = expoPush({
  tokens: () => Object.keys(reg()),
  log,
  forget: (t) => { const r = reg(); delete r[t]; store.setItem("utopia:push", JSON.stringify(r)); },
});
const toPush = pushNative(push);
void toPush; // wired as the headless `native` so a firing rule reaches the phone; see packages/runner/README.md (after-landing: the headless build routes device.native here).

/**
 * Loads the device background path and returns one-pass runBackground. The app's native modules (expo-*) don't load in a bare
 * Node on a Pi, so this is wired through the app's headless build (see README); if it can't load here, the loop stays up and
 * each pass is a no-op, rather than crashing the service.
 */
async function background(): Promise<(now: number) => Promise<unknown>> {
  try {
    const { backgroundRun } = (await import("../packages/runner/background")) as { backgroundRun: (now: number) => Promise<boolean> };
    return (now) => backgroundRun(now);
  } catch (e) {
    log(`[runner] device background path not loadable here (${e instanceof Error ? e.message : String(e)}).`);
    log("[runner] run under the app's headless build so expo modules resolve (packages/runner/README.md). Idling.");
    return async () => undefined;
  }
}

const runner = makeRunner(config, { runBackground: await background(), log });
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (log(`\n[runner] ${sig}, stopping`), runner.stop()));
await runner.start();
log(`[runner] stopped after ${runner.stats.passes} pass(es), ${runner.stats.failures} failure(s)`);
