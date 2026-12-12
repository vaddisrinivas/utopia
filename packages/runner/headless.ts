import { ask } from "../../src/utopia/ai";
import { smallAI } from "../../src/utopia/brain";
import { checkBudget } from "../../src/utopia/budget";
import { library, native } from "../../src/utopia/device";
import { asksAny, open } from "../../src/utopia/channel";
import { linked } from "../../src/utopia/home";
import { log } from "../../src/utopia/log";
import { gate, needsScreen, ownData, SCREEN, type Op, type UtopiaPackage } from "../../src/utopia/package";
import { checkNative } from "../../src/utopia/perms";
import { AppRuntime } from "../../src/utopia/runtime";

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
    native: (kind, args) => {
      const refused = (SCREEN.includes(kind) ? `can't use ${kind} without its screen` : null) ?? gate(pkg.utopia, kind, args) ?? checkNative(id, kind) ?? checkBudget(id, kind);
      if (refused) throw new Error(`${pkg.name} ${refused}`);
      return native(kind, kind === "notify" ? { title: pkg.name, ...(args as object) } : args, id);
    },
  });
  if (!failed) await rt.run(ops as Op[], event); // a migration that failed opens nothing
  if (failed) return { ok: false, text: failed };
  const own = ownData(rt.data); // linked data and the declared model are never saved into this app
  open(id).save(own); // through its channel handle: only its own data
  told(id);
  return { ok: true, text: said || "Done" };
}
