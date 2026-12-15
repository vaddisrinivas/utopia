import { ask } from "../ai/ai";
import { smallAI } from "../ai/brain";
import { checkBudget } from "../runtime/budget";
import { library, native } from "../device/device";
import { asksAny, open } from "../sync/channel";
import { linked } from "../device/home";
import { log } from "../device/log";
import { needsScreen, ownData, SCREEN, type Op, type UtopiaPackage } from "../runtime/package";
import { run } from "../runtime/capabilities";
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

export async function runHeadless(id: string, action: string, event: Record<string, unknown> = {}): Promise<Ran> {
  const pkg = library.get(id), ops: unknown = pkg?.utopia.actions?.[action];
  if (!pkg) return { ok: false, text: `No app ${id} here` };
  const screen = needsScreen(ops), no = !allowed(pkg) ? "isn't allowed yet: open it once" : !Array.isArray(ops) ? `has no action ${action}` : screen ? `can't use ${screen} without its screen` : "";
  if (no) return { ok: false, text: `${pkg.name} ${no}` };
  let failed = "", said = "";
  const rt = new AppRuntime(pkg, library.data(id), {
    toast: (m) => void (said = m),
    failed: (kind, m) => {
      log(id, kind, m);
      if (kind === "action") failed ||= m;
    },
    ask: smallAI() ? (p) => {
      const over = checkBudget(id, "ask");
      if (over) throw new Error(`${pkg.name} ${over}`);
      return ask(smallAI(p.length)!, p);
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
  open(id).save(own); // through its channel handle: only its own data
  told(id);
  return { ok: true, text: said || "Done" };
}
