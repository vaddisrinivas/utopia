import { prepare, restoreDemo, withoutDemo } from "../runtime/demoData";
import { ask } from "../ai/ai";
import { smallAI } from "../ai/brain";
import { checkBudget } from "../runtime/budget";
import { library, native } from "../device/device";
import { asksAny, open } from "../sync/channel";
import { linked } from "../device/home";
import { log } from "../device/log";
import { needsScreen, ownData, SCREEN, type Op, type UtopiaPackage } from "../runtime/package";
import { run, executeOn, type Caller } from "../runtime/capabilities";
import type { Adapter } from "../../spec/v3/storage";
import { AppRuntime } from "../runtime/runtime";

/**
 * One action of an installed app, run without its screen: a schedule (schedule.ts), and later a notification button, a link or a workflow step.
 * The gates its screen has (consent, declared permissions, your switches, call budgets), and natives that need the person there are refused.
 * All or nothing: a failure saves nothing, so the data stays as it was.
 */
export type Ran = { ok: boolean; text: string };

/** Whether an app may run without its screen: by the rule for opening it, it asks for nothing or you allowed it. */
export const allowed = (pkg: UtopiaPackage) => library.granted(pkg.utopia.id) || (!pkg.utopia.permissions?.length && !asksAny(pkg.utopia));

const ran = new Set<(id: string) => void>();
/** A run saved an app's data: its open screen starts again from it, so the next tap doesn't save over the run. */
export const onRan = (f: (id: string) => void) => (ran.add(f), () => void ran.delete(f));
/** Something saved an app's data without its screen (a run, a workflow): tells its open screen. */
export const told = (id: string) => ran.forEach((f) => f(id));

/** The store a running action's record changes are checked against (D1): changes are applied by the runtime on its own data, so this one only takes note. */
const sink = { backend: "tinybase", get: async () => undefined, put: async () => undefined, del: async () => undefined, query: async () => ({ rows: [] }), aggregate: async () => 0, tx: async (f: (a: Adapter) => Promise<unknown>) => f(sink as unknown as Adapter), subscribe: () => () => undefined, close: async () => undefined } as unknown as Adapter;

export async function runHeadless(id: string, action: string, event: Record<string, unknown> = {}, caller: Caller = { kind: "app", id }): Promise<Ran> {
  const pkg = library.get(id), ops: unknown = pkg?.utopia.actions?.[action];
  if (!pkg) return { ok: false, text: `No app ${id} here` };
  const screen = needsScreen(ops), no = !allowed(pkg) ? "isn't allowed yet: open it once" : !Array.isArray(ops) ? `has no action ${action}` : screen ? `can't use ${screen} without its screen` : "";
  if (no) return { ok: false, text: `${pkg.name} ${no}` };
  let failed = "", said = "";
  const was = library.data(id), base = was ? withoutDemo(was) : pkg.utopia.schedule?.length ? prepare(pkg, undefined) : undefined; // an app with a schedule that was never opened starts empty, not on its sample rows; sample (demo) rows stay out of a run: no reminder or summary is made from them (ADR 0077)
  const rt = new AppRuntime(pkg, base, {
    toast: (m) => void (said = m),
    // a record change goes through the one door as `data.write`: workspace rules, the agent's limits and audit, a guest's read-only
    record: async (collection, rowId) => { const r = await executeOn(() => sink)("data.write", { app: id, collection, ...(rowId && { id: rowId }), value: {} }, caller); return r.ok ? null : r.text; },
    failed: (kind, m) => {
      log(id, kind, m);
      if (kind === "action") failed ||= m;
    },
    ask: smallAI() ? (p) => {
      const over = checkBudget(id, "ask");
      if (over) throw new Error(`${pkg.name} ${over}`);
      return ask(smallAI(p.length)!, p, id);
    } : undefined,
    linked: () => open(id).linked(),
    native: async (kind, args) => {
      if (SCREEN.includes(kind)) throw new Error(`${pkg.name} can't use ${kind} without its screen`);
      const r = await run({ cap: `device.${kind}`, args, caller: { kind: "app", id }, meta: pkg.utopia, exec: (a) => native(kind, kind === "notify" ? { title: pkg.name, ...(a as object) } : a, id) });
      if (!r.ok) throw new Error(`${pkg.name} ${r.text}`);
      return r.value;
    },
  });
  if (!failed) await rt.run(ops as Op[], event); // a migration that failed opens nothing
  if (failed) return { ok: false, text: failed };
  const own = ownData(rt.data); // linked data and the declared model are never saved into this app
  open(id).save(restoreDemo(own, was)); // through its channel handle: only its own data
  told(id);
  return { ok: true, text: said || "Done" };
}
