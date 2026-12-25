// What a headless run answers, who may start one (moved down from packages/runner/headless.ts, ADR 0097).
import { library } from "@utopia/util/libraryPort";
import { asksAny, type UtopiaPackage } from "./package";
import type { Caller } from "./capabilities";
import { mayOpen } from "@utopia/net/rules";

export type Ran = { ok: boolean; text: string; partial?: boolean }; // `partial`: what was done is saved, so nobody may run it again by itself

/** An app the person allowed and no manager closed: what widgets, cards, search and shortcuts may show. */
export const usable = (id: string) => library.granted(id) && mayOpen(id);
/** Whether an app may run without its screen: by the rule for opening it, it asks for nothing or you allowed it, and no manager closed it. */
const rule = (pkg: UtopiaPackage) => mayOpen(pkg.utopia.id) && (library.granted(pkg.utopia.id) || (!pkg.utopia.permissions?.length && !asksAny(pkg.utopia)));
type Run = (id: string, action: string, event?: Record<string, unknown>, caller?: Caller) => Promise<Ran>;
let runner: Run | null = null, gate: typeof rule | null = null;
/** packages/runner/headless.ts hands over how an app action runs without its screen (a port: runtime sits below runner). `check` replaces the allowed rule (tests only). */
export const setHeadless = (run: Run, check?: typeof rule): void => { runner = run; gate = check ?? null; };
export const runHeadless: Run = (...a) => { if (!runner) throw new Error("an app action ran before packages/runner/headless.ts loaded: import it first"); return runner(...a); };
export const allowed = (pkg: UtopiaPackage) => (gate ?? rule)(pkg);


/** How many rules in a row led to what is being saved now: 0 for the person's own change. Set only around synchronous work, so it never leaks to what else happens meanwhile. */
export let hop = 0;
export const atHop = <T>(n: number, f: () => T): T => { const was = hop; hop = n; try { return f(); } finally { hop = was; } };

/** An action's name in words: "resetDay" and "reset_day" are "Reset day". */
export const actionName = (run: string) => {
  const w = run.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[\s_-]+/g, " ").trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};
