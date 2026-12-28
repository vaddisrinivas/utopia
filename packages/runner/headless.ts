import { prepare, restoreDemo, withoutDemo } from "@utopia/runtime/demoData";
import { ask } from "@utopia/ai/ai";
import { smallAI } from "@utopia/ai/brain";
import { checkBudget } from "@utopia/runtime/budget";
import { nameOf } from "@utopia/runtime/perms";
import { readsOpen } from "@utopia/runtime/openAsks";
import { library } from "@utopia/util/libraryPort";
import { UserError, w } from "@utopia/util/say";
import { isShut } from "@utopia/runtime/shut"; // what a shut app says may hold its rows
import { native, onto } from "@utopia/device/device";
import { open } from "@utopia/sync/channel";
import { allowed, atHop, hop, setHeadless, type Ran } from "@utopia/runtime/ran";
import { linked } from "@utopia/device/home";
import { log } from "@utopia/net/log";
import { needsScreen, ownData, SCREEN, type Op, type UtopiaPackage } from "@utopia/runtime/package";
import type { JsonObject } from "@utopia/a2ui";
import { run, executeOn, type Caller } from "@utopia/runtime/capabilities";
import type { Adapter } from "../../spec/v3/storage";
import { AppRuntime, screenEnds } from "@utopia/runtime/runtime";

/**
 * One action of an installed app, run without its screen: a schedule (schedule.ts), and later a notification button, a link or a workflow step.
 * The gates its screen has (consent, declared permissions, your switches, call budgets), and natives that need the person there are refused.
 * All or nothing: a failure saves nothing, so the data stays as it was.
 */
export { allowed, type Ran };

/** The store a running action's record changes are checked against (D1): changes are applied by the runtime on its own data, so this one only takes note. */
const sink = { backend: "tinybase", get: async () => undefined, put: async () => undefined, del: async () => undefined, query: async () => ({ rows: [] }), aggregate: async () => 0, tx: async (f: (a: Adapter) => Promise<unknown>) => f(sink as unknown as Adapter), subscribe: () => () => undefined, close: async () => undefined } as unknown as Adapter;

/**
 * What a run asked of the device and the AI, in order. A run whose app was saved meanwhile (a tap on another widget, a workflow, the person) is worked out again on what is stored now,
 * and gets these answers again: nothing is sent, asked or shown twice. `moved`: it now asks something else than was answered, so the answers no longer belong to it.
 */
function answers() {
  const kept: { kind: string; key: string; out: Promise<unknown>; value?: unknown }[] = [], rows = new Map<string, Promise<string | null>>();
  let i = 0, again = false, moved = false;
  return {
    /** A run that ends without a save. Once it made a call it is `partial`: that may have gone out, so no job or workflow runs it again by itself. */
    stop: (text: string): Ran => ({ ok: false, text, ...(kept.length > 0 && { partial: true }) }),
    get again() { return again; }, get moved() { return moved; },
    rewind() { i = 0; again = true; },
    ask<T>(kind: string, args: unknown, go: () => Promise<T>): Promise<T> {
      const key = JSON.stringify(args) ?? "", was = kept[i++];
      if (was) { moved ||= was.kind !== kind || (was.key !== key && was.value != null); return was.out as Promise<T>; } // one that answers nothing (a notification with the count in it) may say it otherwise
      if (moved) return Promise.reject(new Error("stopped"));
      const it = { kind, key, out: go() } as (typeof kept)[number];
      kept.push(it);
      it.out.then((v) => (it.value = v), (e: unknown) => (it.value = e));
      return it.out as Promise<T>;
    },
    /** Whether a row may be changed: asked once per row. */
    row(key: string, go: () => Promise<string | null>) { const was = rows.get(key) ?? go(); rows.set(key, was); return was; },
  };
}
/** Another app's list these steps read and nobody has allowed yet: they would run on nothing and call that done. */
const notYet = (pkg: UtopiaPackage, ops: unknown) => {
  const lists = readsOpen(ops, pkg.utopia.actions, library.openAsks(pkg.utopia.id), (a) => !!library.get(a)).map((t) => t.slice(t.indexOf(":") + 1));
  return lists.length ? `may not use ${lists.join(", ")}: turn it on in Settings` : "";
};
type Worked = { was: JsonObject | undefined; before: JsonObject; next: JsonObject; part: boolean; said: string; gone: boolean };

export async function runHeadless(id: string, action: string, event: Record<string, unknown> = {}, caller: Caller = { kind: "app", id }): Promise<Ran> {
  const pkg = library.get(id), ops: unknown = pkg?.utopia.actions?.[action];
  if (!pkg) return { ok: false, text: `No app ${id} here` };
  const screen = needsScreen(ops, pkg.utopia.actions), no = !allowed(pkg) ? "isn't allowed yet: open it once" : !Array.isArray(ops) ? `has no action ${action}` : screen ? `can't use ${screen} without its screen` : notYet(pkg, ops);
  if (no) return { ok: false, text: `${pkg.name} ${no}` };
  const heard = answers();
  for (let first: Worked | undefined; ;) {
    const it = await work(pkg, ops as Op[], event, caller, heard);
    if ("ok" in it) return it;
    await screenEnds(id); // a tap in the open app that still waits for its answer saves first, and this goes on top
    const now = library.data(id), edited = JSON.stringify(now) !== JSON.stringify(it.was);
    if (now?.$locked) return heard.stop(`${pkg.name} is locked`);
    first ??= it;
    if (edited && !heard.moved) { heard.rewind(); continue; } // saved by someone else while it waited: again, on top of that
    const { before, next, part, said, gone } = heard.moved ? first : it; // the answers don't fit what is there now: only the run's own changes go on top
    const saved = atHop(caller.hops ?? hop, () => open(id).save(heard.moved ? onto(now ?? {}, before, next) : next) !== false); // through its channel handle: only its own data
    if (!saved) return heard.stop(`${pkg.name} couldn't save: this device refused it`);
    caller.wrote?.(id, before, next);
    if (part) return { ok: false, partial: true, text: `${pkg.name}: ${w("Only part of it was done, and that part is saved. Don't run it again")}` };
    return { ok: true, text: (!isShut(id) && said) || (gone ? w("There was nothing to remove") : "Done") };
  }
}
/** One go at an action on the data as it is stored now: what it makes of it, not saved yet, or why there is nothing to save. */
async function work(pkg: UtopiaPackage, ops: Op[], event: Record<string, unknown>, caller: Caller, heard: ReturnType<typeof answers>): Promise<Ran | Worked> {
  const id = pkg.utopia.id;
  let failed = "", said = "";
  const was = library.data(id), seen = prepare(pkg, was), base = withoutDemo(seen); // sample (demo) rows stay out of a run, on a never-opened app too: no reminder or summary is made from them (ADR 0077)
  if (was?.$locked) return heard.stop(`${pkg.name} is locked`); // before the run: it must not act on a locked app's stand-in
  const only = library.readOnly(id); if (only) return heard.stop(only);
  const rt = new AppRuntime(pkg, base, {
    toast: (m) => void (said = m),
    // a record change goes through the one door as `data.write`: workspace rules, the agent's limits and audit, a guest's read-only
    record: (collection, rowId) => heard.row(JSON.stringify([collection, rowId]), async () => { const r = await executeOn(() => sink)("data.write", { app: id, collection, ...(rowId && { id: rowId }), value: {} }, caller); return r.ok ? null : r.text; }),
    failed: (kind, m) => {
      if (!heard.again) log(id, kind, m);
      if (kind === "action") failed ||= m;
    },
    ask: smallAI() ? (p) => heard.ask("ask", p, async () => {
      const no = library.openAsks(id).includes("permissions:ai") ? `may not use ${nameOf("ai")}: turn it on in Settings` : checkBudget(id, "ask");
      if (no) throw new Error(`${pkg.name} ${no}`);
      return ask(smallAI(p.length)!, p, id);
    }) : undefined,
    linked: () => open(id).linked(),
    native: (kind, args) => heard.ask(kind, args, async () => {
      if (caller.signal?.aborted) throw new UserError("It was stopped, so nothing changed");
      if (SCREEN.includes(kind)) throw new Error(`${pkg.name} can't use ${kind} without its screen`);
      const r = await run({ cap: `device.${kind}`, args, caller: { kind: "app", id }, meta: library.narrow(pkg).utopia, exec: (a) => native(kind, kind === "notify" ? { title: pkg.name, ...(a as object) } : a, id) });
      if (!r.ok) throw new Error(`${pkg.name} ${r.text}`);
      return r.value;
    }),
  });
  const before = restoreDemo(ownData(rt.data), seen);
  const res = failed ? null : await rt.run(ops, event); // a migration that failed opens nothing
  if (failed) return heard.stop(failed); // nothing is saved
  const no = nothing(res, id) || (caller.signal?.aborted ? w("It was stopped, so nothing changed") : ""); // given up while it hung: another run may be going
  if (no) return heard.stop(`${pkg.name}: ${no}`);
  const own = ownData(rt.data); // linked data and the declared model are never saved into this app
  return { was, before, next: restoreDemo(own, seen), part: res?.status === "partial", said, gone: !!res?.gone };
}
/** Why a run changed nothing (no row to change, or stopped), so it never says "Done"; "" when it did. */
function nothing(res: Awaited<ReturnType<AppRuntime["run"]>> | null, id: string): string {
  if (!res || res.status === "partial" || res.status === "ok" || res.gone) return "";
  log(id, "action", res.errors.join("; "));
  return res.status === "cancelled" ? w("It was stopped, so nothing changed") : w("What it was to change isn't there, so nothing changed");
}
setHeadless(runHeadless); // runtime/capabilities.ts runs app actions through this port
