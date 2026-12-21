import { prepare, restoreDemo, withoutDemo } from "@utopia/runtime/demoData";
import { ask } from "@utopia/ai/ai";
import { smallAI } from "@utopia/ai/brain";
import { checkBudget } from "@utopia/runtime/budget";
import { library } from "@utopia/util/libraryPort";
import { native } from "@utopia/device/device";
import { open } from "@utopia/sync/channel";
import { allowed, setHeadless, told, type Ran } from "@utopia/runtime/ran";
import { linked } from "@utopia/device/home";
import { log } from "@utopia/net/log";
import { needsScreen, ownData, SCREEN, type Op, type UtopiaPackage } from "@utopia/runtime/package";
import { run, executeOn, type Caller } from "@utopia/runtime/capabilities";
import type { Adapter } from "../../spec/v3/storage";
import { AppRuntime } from "@utopia/runtime/runtime";

/**
 * One action of an installed app, run without its screen: a schedule (schedule.ts), and later a notification button, a link or a workflow step.
 * The gates its screen has (consent, declared permissions, your switches, call budgets), and natives that need the person there are refused.
 * All or nothing: a failure saves nothing, so the data stays as it was.
 */
export { allowed, onRan, told, type Ran };
import { onRan } from "@utopia/runtime/ran";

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
setHeadless(runHeadless); // runtime/capabilities.ts runs app actions through this port
