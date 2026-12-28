// Always-on runner: tsx scripts/runner.mts
// Headless, self-hostable (the owner's Raspberry Pi — see packages/runner/README.md). It keeps a phone's background path running with no
// phone: app schedules come due, `when: connector` rules poll, `when: webhook` rules drain the relay, and firing rules push.
// It drives the device code (background.ts → flows.ts), never a copy of it. Config comes from env / a JSON file, empty by default.
import { loadConfig } from "@utopia/runner/config";
import { health, serveHealth } from "@utopia/runner/health";
import { makeRunner } from "@utopia/runner/loop";
import { nodeJobs, pair } from "@utopia/runner/node";
import { expoPush, pushOps } from "@utopia/runner/push";
import { fileStore } from "@utopia/runner/store";

const config = loadConfig();
const log = (l: string) => console.log(l);
const arg = process.argv.slice(2);

// The headless store the device code reads and writes (storage.ts expects a synchronous globalThis.localStorage).
const store = fileStore(config.store);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
if (arg[0] === "pair") { log(await pair(store, config.relay, arg[1] ?? process.env.UTOPIA_CODE)); process.exit(0); } // join the device ring; approve it on a phone in Devices

// Push (N7): the tokens come from the synced snapshot (library.push, key `utopia:push`), so the runner reaches every phone that
// registered. expoPush POSTs to Expo's push service; with no token yet it logs. A token Expo says is gone is dropped from the
// store, so the next sync forgets it. pushOps (below, once the device code is loaded) makes a firing rule's notify and speak one of these pushes.
const reg = (): Record<string, { platform: string; at: number }> => { try { return JSON.parse(store.getItem("utopia:push") ?? "{}"); } catch { return {}; } };
const push = expoPush({
  tokens: () => Object.keys(reg()),
  log,
  forget: (t) => { const r = reg(); delete r[t]; store.setItem("utopia:push", JSON.stringify(r)); },
});

/**
 * Loads the device background path and returns one-pass runBackground. The app's phone-only packages (expo-*, react-native) resolve to
 * stand-ins first (node-register.mjs). If the path still can't load, the loop stays up and each pass is a no-op, rather than crashing the service.
 */
async function background(): Promise<(now: number) => Promise<unknown>> {
  try {
    await import("@utopia/runner/node-register");
    const { backgroundRun } = (await import("@utopia/runner/background")) as { backgroundRun: (now: number) => Promise<boolean> };
    await import("../src/parts"); // the optional parts, as the shell loads them
    const { natives } = await import("@utopia/native/registry"), { library } = await import("@utopia/device/device"), { isLocked } = await import("@utopia/sync/applock");
    pushOps(natives as Parameters<typeof pushOps>[0], push, (app) => (isLocked(app) ? library.get(app)?.name ?? "Utopia" : undefined));
    return async (now) => { if (!(await backgroundRun(now))) throw new Error("the background run failed (the app log has why)"); };
  } catch (e) {
    log(`[runner] device background path not loadable here (${e instanceof Error ? e.message : String(e)}).`);
    log("[runner] idling: nothing will run until this is fixed (see packages/runner/README.md).");
    return async () => undefined;
  }
}

const jobs = nodeJobs(store, config.relay, log); // jobs other devices sent (ADR 0046), once paired: /health lists the queue and dead letters
const runner = makeRunner(config, { runBackground: await background(), runJobs: jobs.run, log });
const up = Date.now(), probe = config.health ? serveHealth(config.health, () => health(runner.stats, config, Date.now(), up, jobs.diag())) : null;
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (log(`\n[runner] ${sig}, stopping`), runner.stop()));
await runner.start();
probe?.close();
log(`[runner] stopped after ${runner.stats.passes} pass(es), ${runner.stats.failures} failure(s)`);
