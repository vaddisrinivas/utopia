// What a headless run answers, who may start one, and who hears that one saved an app's data (moved down from packages/runner/headless.ts, ADR 0097).
import { library } from "@utopia/util/libraryPort";
import { asksAny, type UtopiaPackage } from "./package";
import type { Caller } from "./capabilities";

export type Ran = { ok: boolean; text: string };

/** Whether an app may run without its screen: by the rule for opening it, it asks for nothing or you allowed it. */
const rule = (pkg: UtopiaPackage) => library.granted(pkg.utopia.id) || (!pkg.utopia.permissions?.length && !asksAny(pkg.utopia));
type Run = (id: string, action: string, event?: Record<string, unknown>, caller?: Caller) => Promise<Ran>;
let runner: Run | null = null, gate: typeof rule | null = null;
/** packages/runner/headless.ts hands over how an app action runs without its screen (a port: runtime sits below runner). `check` replaces the allowed rule (tests only). */
export const setHeadless = (run: Run, check?: typeof rule): void => { runner = run; gate = check ?? null; };
export const runHeadless: Run = (...a) => { if (!runner) throw new Error("an app action ran before packages/runner/headless.ts loaded: import it first"); return runner(...a); };
export const allowed = (pkg: UtopiaPackage) => (gate ?? rule)(pkg);

const ran = new Set<(id: string) => void>();
/** A run saved an app's data: its open screen starts again from it, so the next tap doesn't save over the run. */
export const onRan = (f: (id: string) => void) => (ran.add(f), () => void ran.delete(f));
/** Something saved an app's data without its screen (a run, a workflow): tells its open screen. */
export const told = (id: string) => ran.forEach((f) => f(id));

/** An action's name in words: "resetDay" and "reset_day" are "Reset day". */
export const actionName = (run: string) => {
  const w = run.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[\s_-]+/g, " ").trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};
