import { clone } from "@utopia/util/json";
import { saveUnsaved } from "@utopia/util/typed";
import { MessageProcessor, ROOT_SCOPE, evaluate, formatString, getAt, parsePointer, setAt, toBoolean, toDisplayString, type A2uiError, type A2uiFunction, type ActionMessage, type EvalContext, type JsonObject } from "@utopia/a2ui";
import { carry, inputsOf, type Computed } from "./inputs";
import { loadTypes, typesPending } from "./typefns";
import { myName } from "@utopia/util/profile"; import { UserError, inWords, speechTag, w } from "@utopia/util/say";
import { screenOf } from "./session/forms";
import { onlyRead } from "@utopia/util/libraryPort";
import { limit } from "@utopia/net/build";
import { blockMap, expandMessages } from "@utopia/spec/src/blocks";
import { newId } from "@utopia/util/id";
import { BACKUP_KEY, isStepList, migrateData } from "@utopia/spec/src/migrate";
import { flat, impact, modelOf, problems, sameRow, without } from "./model";
import { appFunctions } from "./functions";
import { live } from "@utopia/blocks/notionLive";
import { runScript } from "./toolhost";
import { coerce, computedOrder, DATA_OPS, DATA_VERSION, dataVersionOf, initialData, LIMITS, migrationsDue, olderThan, ownData, unknownFunctions, shapeOf, surfaces, notionCatalogSpec, type Shape, type Op, type UtopiaPackage, appStrings, catalogFor } from "./package";
import { isObj, listWith, rowIn } from "@utopia/util/obj";
import { owned } from "./demoData";
import { hasOwnLock, ownOpen, setOwnOpen } from "./shut";
import { ON, settled, takes, tapes } from "./recording";
import { takeBack } from "./takeback";
import { mentioned } from "@utopia/spec/src/migrate";

/** What the device provides to a running app. Everything is optional; missing pieces fail soft with a toast. */
export type RuntimeHost = {
  /** Stores the data. False when the device refused it and has said so itself; a sentence, given back or thrown, when it can't be saved. */
  save?(data: JsonObject): unknown;
  toast?(message: string): void;
  /** An action or computed value failed (for the device log, which strips values). */
  failed?(kind: "action" | "computed", message: string): void;
  /** An action finished: its name and how long it took (kept only for an app that turned traces on, packages/obs). */
  timed?(action: string, ms: number): void;
  ask?(prompt: string): Promise<string>;
  native?(kind: string, args: unknown): Promise<unknown>;
  /** Other apps' shared data, mounted read-only at /$apps/<app>/<key> (see `utopia.uses`). */
  linked?(): JsonObject;
  /** A system app's live view of Utopia (src/shell/sys.ts), mounted read-only at /$sys. */
  sys?(): JsonObject;
  /** D1: asked before a record changes (a row added, changed, removed or moved in a list): the refusal in plain words, or null to go on. Screen state never asks. */
  record?(collection: string, id?: string): Promise<string | null>;
  /** Why this app's data may only be read now (`library.readOnly`), or undefined. */
  refuse?(): string | undefined;
  /** Why the person may only read it (`reading`: someone else's share), or undefined. What is on their own screen is still saved: `save` takes only that. */
  reads?(): string | undefined;
  /** Asked before an action runs, with its steps: something in it may need the person's yes first. Nothing to ask: undefined. */
  before?(ops: Op[]): Promise<void> | undefined;
  /** The language the app's own `strings` are read in (default English). */
  lang?: string;
};

/** Saved data over the app's defaults at every depth: an update's new settings appear, what you saved wins. */
const fill = (base: unknown, mine: unknown): unknown =>
  isObj(base) && isObj(mine) ? Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(mine)])].map((k) => [k, k in mine ? fill(base[k], mine[k]) : base[k]])) : mine === undefined ? base : mine;
/** Stops a runaway loop (nested each) from freezing the app; real actions use a handful of steps. */
const MAX_STEPS = 5000;
/** One top-level action, shared by its nested `if` / `each` runs; or a migration, which only changes data and walks every saved item, so it gets more steps. */
type Act = { /** what the app says of it, told once it is stored; none: told at once */ said?: string[]; /** the data before and after each stretch of its steps between two waits, and the screens it left open */ did?: [JsonObject, JsonObject][]; at?: string[]; awaited: boolean; steps: number; migrating?: boolean; depth?: number; since?: number; key?: string; refused?: string; looked?: boolean; missed?: string; gone?: string; kept?: [string[], unknown][] };
/** The steps that write, each at the path under its own name. */
const WRITES = ["add", "remove", "patch", "move", "set", "inc", "toggle", "reset"];
/** Every step these can come to: both ways of an `if`, what an `each` repeats, the actions they call. */
const reached = (ops: unknown, actions: Record<string, Op[]>, seen = new Set<string>()): Op[] => (Array.isArray(ops) ? (ops as Op[]) : []).flatMap((op) => {
  const name = "call" in op ? String(op.call) : "", called = name && !seen.has(name) ? actions[name] : undefined;
  if (called) seen.add(name);
  return [op, ...[op.then, op.else, op.do, called].flatMap((l) => reached(l, actions, seen))];
});
/** What one verb of an op does with it. */
type Verb = (op: Op, event: Record<string, unknown>, act: Act) => void | Promise<void>;
/** Time one stretch of steps may run without waiting on the device or AI (ms): a runaway loop of slow ops stops with a message instead of freezing the app. */
const MAX_RUN_MS = 4000;
/** A switched-off thing that stopped an action before it changed anything is no half. */
const stopped = (name: string, reason: string, untouched: boolean, sys: boolean) => (untouched && (name === "Refused" || sys) ? reason : w("Stopped halfway: {why}", { why: reason }));
/** Waiting on the device or AI lets the person type meanwhile: from here a failure keeps what happened rather than roll back over them. */
const waitOn = <T>(act: Act, p: T | Promise<T>) => ((act.awaited = true), Promise.resolve(p).finally(() => void (act.since = undefined))); // time spent waiting isn't the app's: the clock restarts after it

/**
 * Runs one package: one shared data store across the app's surfaces, a navigation stack,
 * computed paths, and the local agent that answers A2UI events with `utopia.actions` ops.
 */
/** How an action went, for whoever ran it (a link, MCP, another app): ok; partial (stopped halfway, what ran before the stop is kept); rejected (nothing changed: a rule said no or it failed before any device or AI step); cancelled (the person or a timeout stopped it). */
export type Result = { status: "ok" | "partial" | "rejected" | "cancelled"; errors: string[]; gone?: true }; // `gone`: only a removal of a row already gone, so the goal is reached

const midway = new Set<AppRuntime>(), waiting = new Set<() => void>(); // open screens in the middle of an action, and who waits for one to end
export const acting = () => midway.size > 0;
/** Once no open screen of the app is in the middle of an action: what is saved before that, its end would count as never seen. One that hangs is waited for `ms` at most. */
export async function screenEnds(id: string, ms = 10_000) {
  for (const till = Date.now() + ms; Date.now() < till && [...midway].some((r) => r.pkg.utopia.id === id);) {
    let late: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((ok) => { waiting.add(ok); late = setTimeout(ok, till - Date.now()); });
    clearTimeout(late);
  }
}

export class AppRuntime {
  readonly processor: MessageProcessor;
  readonly errors: A2uiError[] = [];
  /** op failures (also toasted) and computed ones (once per path); the admission gate requires none */
  readonly failures: string[] = [];
  data: JsonObject;
  stack: string[];
  private asking = new Set<string>(); // actions waiting on a reminder, or on the camera, a file or AI whose answer they keep
  private syncing = false;
  /** The action running now, by name (the optional `by` field of a list takes it). */
  private by = "";
  /** computed values in dependency order, so one that reads another sees its fresh result */
  private readonly computed: Computed[];
  private readonly kept = new Map<string, { at: number; read: unknown[]; shown: unknown }>(); // each formula's last answer and what it read
  private readonly failed = new Set<string>();
  private seenPages: unknown;
  /** the built-ins plus the app's own `utopia.functions` */
  private readonly fns: Readonly<Record<string, A2uiFunction>>;

  private burst: 0 | 1 | 2 = 0; // values written in one step: 1 the first is saved, 2 more came after it

  /** `bare`: the data only, no screens built (see `values`). */
  constructor(public pkg: UtopiaPackage, saved: JsonObject | undefined, private host: RuntimeHost = {}, private readonly bare = false) {
    const computed = pkg.utopia.computed ?? {};
    this.computed = computedOrder(computed).order.flatMap<Computed>((path) => { const seg = parsePointer(path); return seg?.length ? [[path, seg, computed[path], inputsOf(computed[path], pkg.utopia.functions)]] : []; });
    const base = catalogFor(pkg.utopia);
    this.fns = { ...base.functions, ...appFunctions(pkg.utopia.functions, base.functions) };
    for (const k of ["statement", "parseText"]) { const f = this.fns[k]; if (f) (this.fns as Record<string, A2uiFunction>)[k] = { ...f, run: (a, c) => f.run(a, { ...c, locale: speechTag() }) }; } // what a person wrote or their bank did is in their language; every other formula counts with plain digits
    this.processor = new MessageProcessor({ catalogs: [{ ...base, functions: this.fns }, { ...notionCatalogSpec, functions: this.fns }], limits: { componentsPerSurface: 400 }, onError: (e) => this.errors.push(e) });
    if (!bare) this.processor.process(expandMessages(pkg.messages, blockMap(pkg.utopia.blocks))); // custom building blocks → built-in components (renderer/blocks.ts)
    this.data = this.opened(saved);
    this.stack = [surfaces(pkg)[0]];
    this.sync();
    const lost = bare ? [] : unknownFunctions(pkg);
    if (lost.length) queueMicrotask(() => this.host.toast?.(`Some of ${pkg.name} shows blank: this Utopia doesn't know ${lost.join(", ")}`)); // after the screen that's opening renders
    this.processor.subscribe(() => {
      const typed = this.processor.getSurface(this.current)?.data;
      if (this.syncing || !typed || typed === this.data) return;
      const { data: d, lost } = carry(this.data, typed as JsonObject, this.computed, this.pkg.utopia.functions);
      if (lost) this.host.toast?.(w("This app can't do that here."));
      if (this.only && this.facts(d) !== this.facts(this.data)) return this.show(), void this.host.toast?.(this.only); // a field typed in goes back to what is stored
      this.data = d;
      this.show(true);
      if (this.burst) return void (this.burst = 2);
      this.keepTyped(); // the first at once; what is written right after it (a note's time and plain copy) is one more save, not one each: on a slow phone each takes a while
      this.burst = 1;
      queueMicrotask(() => { const more = this.burst === 2; this.burst = 0; if (more) this.keepTyped(); });
    });
  }
  /** Saves a field just typed in; the person hears why when it can't be. */
  private keepTyped() {
    let no: unknown;
    try { no = this.persist(); } catch (e) { no = inWords(e); }
    if (typeof no === "string") this.host.toast?.(no);
  }

  /**
   * A device still on the older app can sync rows in the old shape into data already at this version. The declared renames run
   * again over it, only for an old name the app (its migrations aside) no longer mentions: a blank can be repaired, a moved new
   * value can't be told apart. Never defaults (a cleared field may be a missing key), ops or splits.
   */
  private catchUp(saved: JsonObject, to: number): JsonObject {
    const used = mentioned([this.pkg.messages, { ...this.pkg.utopia, migrations: undefined }]);
    const steps = migrationsDue(this.pkg, 0).flatMap(([, s]) => (isStepList(s) ? s : [])).filter((s) =>
      (s.do === "rename" || s.do === "move") && !used.has(s.from.split("/").filter((k) => k !== "*").pop()!));
    if (!steps.length) return saved;
    const r = migrateData({ ...saved, [DATA_VERSION]: to - 1 }, { version: to, steps: { [to]: steps } });
    if (!r.ok) return saved; // left as it was, like a migration that fails
    const { [BACKUP_KEY]: _b, ...data } = r.data as JsonObject;
    return { ...data, ...(BACKUP_KEY in saved && { [BACKUP_KEY]: saved[BACKUP_KEY] }) };
  }

  /**
   * Saved data brought up to the app's dataVersion before defaults fill it: each migration it hasn't had, once, in order.
   * All or nothing: ops never change what they read (setAt copies), so on a failure `saved` is still as it was and the app opens on it.
   * The save after it changes $version, so History keeps the data as it was first (library.save).
   */
  migrate(saved: JsonObject): JsonObject {
    const from = Number(saved[DATA_VERSION]) || 0, to = dataVersionOf(this.pkg), act: Act = { awaited: false, steps: 0, migrating: true };
    if (to === from) return this.catchUp(saved, to);
    if (to < from) return saved; // saved by a newer version of the app
    let at = from;
    try {
      const due = migrationsDue(this.pkg, from);
      // each version in the style it was written: ops, or declarative steps (ADR 0066: idempotent, with the old shape kept as $backup until a sync finishes)
      this.data = due.some(([, s]) => isStepList(s)) && !saved[BACKUP_KEY] ? { ...saved, [BACKUP_KEY]: { [DATA_VERSION]: from, data: saved } } : saved;
      for (const [n, ops] of due) {
        at = n;
        if (isStepList(ops)) {
          const r = migrateData({ ...this.data, [DATA_VERSION]: n - 1 }, { version: n, steps: { [n]: ops } });
          if (!r.ok) throw new Error(String(r.text).replace(/^.*?: /, ""));
          this.data = r.data as JsonObject;
          continue;
        }
        if (!Array.isArray(ops)) throw new Error("it isn't a list of ops");
        this.steps(ops, {}, act);
      }
      return { ...this.data, [DATA_VERSION]: to };
    } catch (e) {
      const reason = `Updating the data to version ${at} failed, so the app opened on the data as it was: ${(e as Error).message}`;
      this.failures.push(reason);
      this.host.failed?.("action", reason);
      queueMicrotask(() => this.host.toast?.(`${this.pkg.name} couldn't update your data for this version, so it opened as it was`)); // after the screen that's opening it renders
      return saved;
    }
  }

  /** An app's data as it would open (migrated, defaults filled, computed values) without building its screens: a home widget. */
  static values(pkg: UtopiaPackage, saved: JsonObject | undefined, linked?: () => JsonObject) {
    return new AppRuntime(pkg, saved, { linked }, true).data;
  }

  /** Why nothing may be saved: the app is older than its data. Screen state still changes, so one can look around. */
  private only?: string;
  private guest?: string;
  private get screen() { return screenOf(this.pkg); }
  /** The data a save would be about: no screen state, nothing mounted, no formula's answer (one may read the clock). */
  private facts(d: JsonObject): string {
    const free = this.free();
    return JSON.stringify(Object.entries(d).filter(([k]) => !free(k)));
  }
  /** Whether a top-level key is not the app's data: it may change in an app that is only read. */
  private free() {
    const worked = new Set(this.computed.map(([, seg]) => seg[0]));
    const screen = this.screen;
    return (key: string) => key.startsWith("$") || screen.has(key) || worked.has(key);
  }
  /**
   * An app that is only read: an action that would write into its data stops before its first step if one of its steps reaches outside the app (microphone, camera,
   * file window, notification, network, AI), as that can't be taken back. Both ways of an `if` count: which one it takes may depend on what comes back from outside.
   */
  private lookAhead(ops: Op[], event: Record<string, unknown>, act: Act) {
    if (!this.only || act.looked || act.migrating) return;
    act.looked = true;
    if (this.tooFar(ops, event)) throw new UserError(this.only);
  }
  /** Whether an action reaches outside and would write into the data of an app that is only read. */
  private tooFar(ops: Op[], event: Record<string, unknown>): boolean {
    if (!this.only) return false;
    const all = reached(ops, this.pkg.utopia.actions ?? {}), free = this.free();
    if (!all.some((op) => "native" in op || "ask" in op)) return false; // only changes data: the end of the action sees what really changed
    const keeps = (p: unknown) => { try { return !free(this.path(p, event)[0]); } catch { return true; } };
    return all.some((op) => [...WRITES, "into"].some((k) => k in op && keeps(op[k])));
  }
  private bar = (d: JsonObject | undefined) => {
    const old = olderThan(this.pkg, d) ? onlyRead(this.pkg.name) : this.host.refuse?.();
    this.guest = old ? undefined : this.host.reads?.();
    this.only = old ?? this.guest;
  };
  private opened(saved: JsonObject | undefined): JsonObject {
    this.bar(saved);
    const mine = saved ? this.migrate(saved) : {}, data = fill(initialData(this.pkg), mine) as JsonObject;
    if ((mine.ui as JsonObject | undefined)?.editing && mine.draft) data.draft = mine.draft; // an open edit is as it was left: a default filled in here would be written onto the row by Save
    if (saved && !(DATA_VERSION in mine)) delete data[DATA_VERSION]; // unversioned data a migration failed on stays unversioned, so it's tried again
    return { ...data, ...this.mounts() };
  }
  /** Its data changed outside (another device, the assistant, an Undo): shown in the screens that are open. Never while it is `acting`: that would drop what the action did so far. */
  take(saved: JsonObject | undefined) {
    this.data = this.opened(saved);
    this.sync();
  }

  /** Another app's shared data changed: remount it and recompute. */
  relink() {
    this.bar(this.data); // a sync may have refused a newer copy meanwhile
    if (!this.host.linked && !this.host.sys) return;
    this.data = { ...this.data, ...this.mounts() };
    this.sync();
  }

  private door = false; // the app's own lock is open (shut.ts), as this runtime last saw it
  private mounts(): JsonObject {
    const lock = hasOwnLock(this.pkg);
    this.door = lock && !this.bare && ownOpen(this.pkg.utopia.id);
    return { ...(lock && { $open: this.door }), $me: { name: myName() }, ...(this.host.linked ? { $apps: this.host.linked() } : {}), ...(this.host.sys ? { $sys: this.host.sys() } : {}), ...(Object.keys(modelOf(this.pkg.utopia)).length ? { $model: modelOf(this.pkg.utopia) as unknown as JsonObject } : {}), ...(this.pkg.utopia.session ? { $session: this.pkg.utopia.session as unknown as JsonObject } : {}), ...(this.pkg.utopia.strings ? { $t: appStrings(this.pkg.utopia, this.host.lang ?? "en") } : {}) }; // $t: the app's own words, read by t()
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  /** Back on the screens it was left on. They get the data at once: a write to a screen that has none yet would be taken for all of the app's data. */
  resume(stack: string[]) {
    saveUnsaved();
    this.stack = stack;
    this.show();
  }

  /** A change outside an action (opening, linked data, a field the person typed in): show it and save it. */
  private sync() {
    this.show();
    this.persist();
  }

  /** Push the store (with fresh computed values) into the visible surface. `typed`: a field changed, so a formula that reads nothing new keeps its answer (for a second: one may read the clock). */
  private show(typed = false) {
    const lv = live(this.data, this.seenPages); // Notes' databases and synced blocks (N3): worked out again for the notes that changed
    this.data = lv.data as JsonObject; this.seenPages = lv.pages;
    const now = Date.now();
    for (const [path, seg, expr, reads] of this.computed) {
      const last = typed ? this.kept.get(path) : undefined;
      if (last && now - last.at < 1000 && now >= last.at && getAt(this.data, seg) === last.shown && reads!.every((p, i) => getAt(this.data, p) === last.read[i])) continue;
      const read = reads?.map((p) => getAt(this.data, p)), bad = this.failures.length, value = this.compute(path, expr);
      try {
        const old = getAt(this.data, seg), rows = Array.isArray(old) && Array.isArray(value) && old.length === value.length && old.every((r, i) => r === value[i]); // the same rows (a sort or filter hands back the data's own): no need to serialise a 100,000-row list twice
        if (!rows && JSON.stringify(old) !== JSON.stringify(value)) this.data = setAt(this.data, seg, value ?? null);
      } catch (e) {
        this.fail(path, e);
      }
      if (read && value !== undefined && bad === this.failures.length) this.kept.set(path, { at: now, read, shown: getAt(this.data, seg) }); else this.kept.delete(path);
    }
    if (this.bare) return;
    this.syncing = true;
    this.processor.setAll(this.current, this.data);
    this.syncing = false;
  }

  private persist() {
    if (hasOwnLock(this.pkg) && !this.bare && (this.data.$open === true) !== this.door) setOwnOpen(this.pkg.utopia.id, (this.door = !this.door)); // only a change made here: a run that started earlier must not open it again
    if (this.only && !this.guest) return;
    const own = ownData(this.data); // linked data, the declared model and the app's own words are never saved into its data
    if (this.host.sys) delete own.$sys; // nor a system app's view of Utopia; any other app's own "$sys" key is its data
    return this.host.save?.(settled(own as JsonObject, this.bare ? undefined : tapes.get(this.pkg.utopia.id)));
  }

  /** A2UI event → local agent. Returns when every op (including async native/AI ops) is done, and how it went. */
  async onAction(message: ActionMessage): Promise<Result> {
    const { name, context } = message.action;
    if (name === "go") return this.run([{ go: context.to }], context);
    if (name === "back") return this.run([{ back: true }], context);
    const ops = this.pkg.utopia.actions?.[name];
    if (!ops) return void this.host.toast?.(`No handler for “${name}”`), { status: "rejected", errors: [`No action ${name}`] };
    this.by = name;
    return this.run(ops, context);
  }

  /** What the app's own embedded pages may do (renderer/kit.tsx Embed, bridge.ts): the same data, actions and natives the app has, no more. */
  read = (path: string) => { const seg = parsePointer(path); if (!seg?.length) throw new Error(`Bad path ${path}`); return this.get(seg) ?? null; };
  write(path: string, value: unknown) {
    const seg = parsePointer(path);
    if (!seg?.length || /^\$(apps|sys)$/.test(seg[0])) throw new Error(`Can't write ${path}`);
    if (this.only && !(this.guest && this.screen.has(seg[0]))) throw new UserError(this.only);
    this.put(seg, value);
    this.show();
    const no = this.persist();
    if (no === false || typeof no === "string") throw new UserError(no || "Not saved: this device refused it");
  }
  call(name: string, args: Record<string, unknown> = {}) {
    const ops = this.pkg.utopia.actions?.[name];
    if (!Array.isArray(ops)) throw new Error(`No action ${name}`);
    this.by = name;
    return this.run(ops, args);
  }
  native(kind: string, args: unknown) {
    if (!this.host.native) throw new Error(`${kind} is not available here`);
    return this.host.native(kind, args);
  }

  private typed = false;
  /** Actions running now: their changes are saved at the end. */
  get acting() { return this.going; }
  set acting(n: number) {
    this.going = n;
    if (!this.host.save) return; // a run without a screen: headless.ts saves it
    if (n) midway.add(this);
    else { midway.delete(this); waiting.forEach((go) => go()); waiting.clear(); }
  }
  private going = 0;
  /** What an action waits for before its first step: the app's libraries, and the person's yes to something in it. */
  private ready(ops: Op[]): Promise<void> | undefined {
    const load = !this.typed && typesPending(this.pkg), by = this.by;
    if (!load) this.typed = true;
    const first = this.host.before?.(ops);
    if (!load && !first) return undefined;
    return (async () => {
      if (load) await loadTypes(this.pkg).catch(() => undefined); // a tap before the app's libraries are in waits, and is not lost; one that can't load (offline) fails only the calls that need it, by name
      if (first) { await first; this.relink(); }
      this.by = by;
    })();
  }
  /** An action that didn't do all it should: written down for the app's log. */
  private note(reason: string) {
    this.failures.push(reason);
    this.host.failed?.("action", reason);
    return reason;
  }
  /** What the screen couldn't draw, or a tap it couldn't work out: in the app's log once; a tap also says so, or it would seem to do nothing. */
  readonly partFailed = (e: A2uiError) => {
    if (e.path?.endsWith("/action")) {
      this.note(e.message);
      this.host.toast?.(w("This app can't do that here."));
      return;
    }
    if (this.failed.has(e.path!)) return;
    this.failed.add(e.path!);
    this.note(e.message);
  };
  /** How an action went that ran to its end; `data`: what there was before it. */
  private outcome(act: Act, data: JsonObject): Result {
    if (act.refused) { // the rest of the action ran (the form is cleared, nothing is added twice): say why there is no reminder
      this.host.toast?.(this.note(act.refused));
      return { status: "partial", errors: [act.refused] };
    }
    const untouched = this.data === data, missed = act.missed ?? (untouched && !act.awaited ? act.gone : undefined); // a row already gone only counts when the action did nothing else
    if (!missed) return { status: "ok", errors: [] };
    return { status: untouched ? "rejected" : "partial", errors: [missed], ...(!act.missed && { gone: true as const }) }; // nothing to tell the person (a second tap on a row already gone, a form with no row chosen), but the caller must not hear "ok"
  }
  /** Back to how it was before the action, and why. If it waited on the device or AI, only what the action itself did goes: what was typed or saved meanwhile stays, and where the two can't be told apart all of it stays on the screen. */
  private undo(act: Act, data: JsonObject, stack: string[], reason = "") {
    const worked = new Set(this.computed.map(([, seg]) => seg[0])), own = (d: JsonObject) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith("$") && !worked.has(k))) as JsonObject; // a formula's answer follows by itself
    let stays = "";
    this.data = act.awaited ? takeBack(this.data, (act.did ?? []).map(([was, did]) => [own(was), own(did)]), () => (stays = w("What you entered is still on this screen, but it isn't stored."))) : data;
    if (!act.awaited || this.stack === act.at) this.stack = stack;
    this.show();
    if (reason || stays) this.host.toast?.([reason && stays && !/[.!?]$/.test(reason) ? `${reason}.` : reason, stays].filter(Boolean).join(" ")); // one message: the next would replace it
  }
  /** What the action has said so far. */
  private tell(act: Act) { act.said?.splice(0).forEach((m) => this.host.toast?.(m)); }
  /** Stores what the action made, and only then says what the app says of it: "Saved" is never told of what the device refused. */
  private settle(act: Act, result: Result, data: JsonObject, stack: string[]): Result {
    let no: unknown;
    try { no = this.persist(); } catch (e) { no = inWords(e); }
    if (no !== false && typeof no !== "string") return this.tell(act), result;
    this.undo(act, data, stack, no || undefined); // false: the banner has said it
    return { status: act.awaited ? "partial" : "rejected", errors: [this.note(no || "Not saved: this device refused it")] };
  }
  /** One top-level action: shown after every step, saved once at the end; a failure before any device or AI call undoes it all. */
  async run(ops: Op[], event: Record<string, unknown>): Promise<Result> {
    const wait = this.heard(ops, this.ready(ops));
    if (wait) await wait;
    saveUnsaved(); // before the snapshot an undo goes back to
    const act: Act = { awaited: false, steps: 0, key: JSON.stringify([ops, event]), said: [] }, data = this.data, stack = this.stack, t0 = Date.now(), by = this.by;
    if (this.asking.has(act.key!)) return { status: "cancelled", errors: [] }; // the same tap again while the first still waits: once is enough
    let result: Result;
    this.acting++;
    try {
      await this.steps(ops, event, act);
      if (this.only && this.facts(this.data) !== this.facts(data)) throw new UserError(this.only);
      result = this.outcome(act, data);
    } catch (e) {
      const reason = (e as Error).message;
      result = { status: (e as Error).name === "AbortError" ? "cancelled" : act.awaited ? "partial" : "rejected", errors: [this.note(reason)] };
      if (!act.awaited || this.only) {
        this.host.timed?.(by, Date.now() - t0);
        return this.undo(act, data, stack, inWords(e)), result;
      }
      act.said!.push(stopped((e as Error).name, inWords(e), this.facts(this.data) === this.facts(data), this.pkg.utopia.id.startsWith("sys-")));
    } finally {
      this.acting--;
      this.asking.delete(act.key!);
      if (act.kept) {
        for (const [seg, was] of act.kept.reverse()) if (was != null && this.get(seg) == null) this.put(seg, was);
        this.show();
      }
    }
    this.host.timed?.(by, Date.now() - t0);
    const end = this.settle(act, result, data, stack);
    this.unkept(); // after what the app says: the last message is the one that stays
    return end;
  }

  /** Ops in order, each shown as it lands: at once while they only change data (so a migration runs before the app opens), through a promise from the first that waits on the device or AI. */
  private steps(ops: Op[], event: Record<string, unknown>, act: Act, from = 0): void | Promise<void> {
    this.lookAhead(ops, event, act);
    if (!act.migrating && this.data !== act.did?.at(-1)?.[1]) (act.did ??= []).push([this.data, this.data]); // the first step, or something else changed it while this waited
    for (let i = from; i < ops.length; i++) {
      const wait = this.step(ops[i], event, act);
      if (wait) this.tell(act); // it goes on after the device or AI: what it said before that ("Working on it") can't wait
      if (wait) return wait.then(() => (this.show(), this.steps(ops, event, act, i + 1)));
      if (act.migrating) continue;
      this.show();
      act.did!.at(-1)![1] = this.data;
      act.at = this.stack;
    }
  }

  private ctx(event: Record<string, unknown>): EvalContext {
    return { data: { ...this.data, $event: event }, scope: ROOT_SCOPE, functions: this.fns };
  }
  private eval = (v: unknown, event: Record<string, unknown>) => evaluate(v, this.ctx(event));
  /** A formula that throws yields empty; it's recorded once, not on every change. */
  private compute(path: string, expr: unknown) {
    try {
      return this.eval(expr, {});
    } catch (e) {
      this.fail(path, e);
      return undefined;
    }
  }
  private fail(path: string, e: unknown) {
    if (this.failed.has(path) || (typesPending(this.pkg) && (e as Error).message.includes("is still loading"))) return; // a library still on its way (loadTypes) is no failure: take() works it out again
    this.failed.add(path);
    this.failures.push(`computed ${path}: ${(e as Error).message}`);
    this.host.failed?.("computed", `computed ${path}: ${(e as Error).message}`);
  }
  private path(p: unknown, event: Record<string, unknown>) {
    const s = typeof p === "string" && p.includes("${") ? formatString(p, this.ctx(event)) : p;
    const seg = typeof s === "string" ? parsePointer(s) : null;
    if (!seg?.length) throw new Error(`Bad path ${String(p)}`);
    return seg;
  }
  /** The model's rules for a record about to be saved in a top-level list: its relations, unique fields and process hold, and with `submit` its required fields and checks; else the error naming each field. A new record in a process starts at its start state. */
  private holds(seg: string[], row: Record<string, unknown>, was: Record<string, unknown> | undefined, submit: boolean) {
    const key = seg[0], model = modelOf(this.pkg.utopia), s = seg.length === 1 ? model[key]?.states : undefined;
    if (!this.modelled(seg)) return row;
    if (!was && s && (row[s.field] == null || row[s.field] === "")) row = { ...row, [s.field]: s.start };
    const bad = flat(problems(model, this.data, key, row, { submit, was, test: (rule, r) => toBoolean(evaluate(rule, { ...this.ctx({}), data: { ...this.data, $row: r } })) }));
    if (bad.length) throw new Error(`${key}: ${bad.join("; ")}`);
    return row;
  }
  private modelled = (seg: string[]) => seg.length === 1 && !!modelOf(this.pkg.utopia)[seg[0]];
  /** A list the model has rules for, or one other lists point at (its rows' deletes follow the delete rules). */
  private guarded = (seg: string[]) => seg.length === 1 && (this.modelled(seg) || Object.values(modelOf(this.pkg.utopia)).some((m) => Object.values(m.relations ?? {}).some((r) => r.to === seg[0])));
  /** Delete one row of a modelled list by its delete rules: blocked (the action fails and says what is in the way), or the rows pointing at it let go, archived or removed with it. */
  private drop(key: string, id: unknown, emptying = false) {
    const model = modelOf(this.pkg.utopia), blocked = impact(model, this.data, key, String(id)).blocked.filter((h) => !(emptying && h.list === key)); // rows of a list being emptied don't hold each other
    if (blocked.length) throw new Error(`Can't delete: ${blocked.map((h) => `${h.ids.length} ${h.list} still use it (${h.field})`).join("; ")}`);
    const next = without(model, this.data, key, String(id));
    this.data = { ...this.data, ...Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== this.data[k])) } as JsonObject;
  }
  private get = (seg: string[]) => getAt(this.data, seg);
  private put = (seg: string[], v: unknown) => (this.data = setAt(this.data, seg, v ?? null));

  /** A JSON answer into a list must fit it, or the action fails and the list stays as it was. */
  private vet(answer: unknown, seg: string[]) {
    const shape = seg.length === 1 ? shapeOf(this.pkg, seg[0]) : undefined;
    if (!Array.isArray(this.get(seg)) && !shape) return answer;
    const fit = fitList(answer, shape);
    if (!fit) throw new Error(`The AI's answer didn't fit ${seg.join("/")}`);
    return fit;
  }

  /** App-supplied JS in the QuickJS sandbox (wasm/script.ts): no host calls; sees only `args`; its returned JSON goes into `into`. Bounded by LIMITS. */
  private script(op: Op, args: unknown, act: Act, event: Record<string, unknown>) {
    const seg = this.path(op.into, event);
    const run = runScript(String(op.script), args, LIMITS.scriptMs);
    if (!run) throw new Error("scripts aren't available here: this Utopia has no sandbox");
    return waitOn(act, run).then((out) => {
      if (out === undefined) throw new Error("script: it must return a value");
      if (out.length > LIMITS.scriptKB * 1024) throw new Error(`script: its answer is over ${LIMITS.scriptKB} KB; return less (a summary, not the whole list)`);
      this.put(seg, JSON.parse(out));
    }, (e: Error) => { throw new Error(`script: ${e.message}`); });
  }

  /** The list a record op changes: a top-level list that holds rows (screen state like a draft or a tab is not a record). */
  private recordOf(op: Op, event: Record<string, unknown>): { collection: string; id?: string } | undefined {
    const k = WRITES.find((x) => x in op);
    if (!k) return;
    let seg: string[];
    try { seg = this.path(op[k], event); } catch { return; }
    const list = Array.isArray(this.get([seg[0]]));
    if (!list || (seg.length === 1 && ["set", "inc", "toggle"].includes(k))) return; // the list as a whole is not one row
    const id = "id" in op ? this.eval(op.id, event) : seg[1];
    return { collection: seg[0], ...(id != null && { id: String(id) }) };
  }
  /** Whether the list has the row an op names; else the action's answer says so (not a migration's: an absent row is normal there). */
  private has(list: unknown, id: unknown, path: unknown, act: Act, as: "missed" | "gone" = "missed"): boolean {
    const there = Array.isArray(list) && list.some((r) => isObj(r) && r.id === id);
    if (!there && !act.migrating) act[as] = `Nothing with id ${String(id)} in ${String(path)}`;
    return there;
  }
  private step(op: Op, event: Record<string, unknown>, act: Act): void | Promise<void> {
    const rec = (this.host.record || this.only) && !act.migrating ? this.recordOf(op, event) : undefined;
    if (rec && this.only) throw new UserError(this.only); // before a device or AI step that would follow
    if (!rec) return this.apply(op, event, act);
    return this.host.record!(rec.collection, rec.id).then((no) => { if (no) throw new Error(no); return this.apply(op, event, act); });
  }
  private apply(op: Op, event: Record<string, unknown>, act: Act): void | Promise<void> {
    this.spend(op, act);
    const verb = Object.keys(this.verbs).find((k) => k in op);
    if (!verb) throw new Error(`Unknown op ${Object.keys(op)[0]}`);
    return this.verbs[verb](op, event, act);
  }

  /** One more step of this action: too many, too slow, or not a migration's kind of step stops it. */
  private spend(op: Op, act: Act) {
    if (++act.steps > (act.migrating ? MAX_STEPS * 100 : Math.min(MAX_STEPS, limit("actionsPerRun") ?? MAX_STEPS))) throw new Error("This action is doing too much");
    if (performance.now() - (act.since ??= performance.now()) > MAX_RUN_MS * (act.migrating ? 10 : 1)) throw new Error("This action is taking too long");
    if (act.migrating && !DATA_OPS.some((k) => k in op)) throw new Error(`a migration can't ${Object.keys(op)[0]}`);
  }

  /** What each verb does; an op that names two takes the first of these. */
  private readonly verbs: Record<string, Verb> = {
    set: (op, event, act) => this.setOp(op, event, act),
    add: (op, event) => this.addOp(op, event),
    remove: (op, event, act) => this.removeOp(op, event, act),
    patch: (op, event, act) => this.patchOp(op, event, act),
    toggle: (op, event) => this.toggleOp(op, event),
    move: (op, event, act) => this.moveOp(op, event, act),
    inc: (op, event) => this.incOp(op, event),
    reset: (op, event) => this.resetOp(op, event),
    go: (op, event) => this.goOp(op, event),
    back: () => { const pop = () => void (this.stack.length > 1 && (this.stack = this.stack.slice(0, -1))), late = saveUnsaved(); return late ? late.then(pop) : pop(); }, // typed while the action waited, and letters not yet out of an editor's page
    each: (op, event, act) => this.eachOp(op, event, act),
    if: (op, event, act) => this.steps(((toBoolean(this.eval(op.if, event)) ? op.then : op.else) as Op[] | undefined) ?? [], event, act),
    toast: (op, event, act) => {
      const m = act.refused ? undefined : toDisplayString(this.eval(op.toast, event));
      if (m !== undefined) void (act.said ? act.said.push(m) : this.host.toast?.(m));
    },
    ask: (op, event, act) => this.askOp(op, event, act),
    native: (op, event, act) => this.nativeOp(op, event, act),
    call: (op, event, act) => this.callOp(op, event, act),
    script: (op, event, act) => this.script(op, this.eval(op.args, event), act, event),
  };

  private needList(cur: unknown, what: string, path: unknown) {
    if (cur != null && !Array.isArray(cur)) throw new Error(`${what} needs a list at ${String(path)}`);
  }

  /** Whether `v` copies from a pick that was called off: the field it goes into keeps what it held. */
  private calledOff(v: unknown, event: Record<string, unknown>, act: Act): boolean {
    if (!act.kept || !isObj(v) || typeof v["@path"] !== "string" || this.eval(v, event) !== undefined) return false;
    const from = this.path(v["@path"], event);
    return act.kept.some(([k]) => k.every((x, i) => from[i] === x));
  }
  private setOp(op: Op, event: Record<string, unknown>, act: Act) {
    const seg = this.path(op.set, event);
    if (this.calledOff(op.to, event, act)) act.kept!.push([seg, this.get(seg)]); // the steps after it see nothing; it comes back when the action ends
    this.put(seg, this.eval(op.to, event));
  }

  private addOp(op: Op, event: Record<string, unknown>) {
    const seg = this.path(op.add, event);
    let item = this.eval(op.item, event);
    if (isObj(item)) item = this.holds(seg, { id: newId(), at: new Date().toISOString(), ...(this.by && this.pkg.utopia.lists?.[seg[0]]?.by && { by: this.by }), ...item }, undefined, op.submit === true); // a list that declares a `by` field says which action made each item
    const cur = this.get(seg);
    this.needList(cur, "add", op.add);
    const arr = Array.isArray(cur) ? cur : [];
    if (seg.length === 1 && modelOf(this.pkg.utopia)[seg[0]]?.kind === "set" && isObj(item) && arr.some((r) => isObj(r) && sameRow(r, item as Record<string, unknown>))) return; // a set already has it
    this.put(seg, op.top ? [item, ...arr] : [...arr, item]);
  }

  private removeOp(op: Op, event: Record<string, unknown>, act: Act) {
    const seg = this.path(op.remove, event), cur = this.get(seg);
    if (!("id" in op)) return this.emptyOut(op, seg, cur);
    const id = this.eval(op.id, event);
    this.needList(cur, "remove with an id", op.remove);
    if (!this.has(cur, id, op.remove, act, "gone")) return;
    if (this.guarded(seg)) return void this.drop(seg[0], id);
    this.put(seg, (cur as unknown[]).filter((r) => !(isObj(r) && r.id === id)));
  }

  /** `remove` without an id: a list only when told to empty it, a value is cleared. */
  private emptyOut(op: Op, seg: string[], cur: unknown) {
    if (Array.isArray(cur) && op.all !== true) throw new Error(`remove needs an id (or "all": true to empty the list) at ${String(op.remove)}`);
    if (Array.isArray(cur) && seg.length === 1) cur.forEach((r) => isObj(r) && this.drop(seg[0], r.id, true)); // every row through its delete rules; the list itself stays
    this.put(seg, this.guarded(seg) ? [] : null);
  }

  /** Where a row is by now: moved to another list elsewhere while its form is open here (`refreshed`), that list. */
  private nowAt(seg: string[], id: unknown): string[] {
    const { ui, draft } = this.data;
    const to = seg.length === 1 && Array.isArray(this.get(seg)) && id && ((isObj(ui) && ui.editing === id) || (isObj(draft) && draft.id === id)) && !rowIn(this.data, seg[0]!, id) ? listWith(this.data, id) : undefined;
    return to ? [to] : seg;
  }

  private patchOp(op: Op, event: Record<string, unknown>, act: Act) {
    const id = this.eval(op.id, event), all = this.eval(op.with, event), seg = this.nowAt(this.path(op.patch, event), id), cur = this.get(seg);
    if (!isObj(all)) throw new Error("patch needs a `with` object");
    const patch = Object.fromEntries(Object.entries(all).filter(([k]) => !this.calledOff(isObj(op.with) ? op.with[k] : undefined, event, act)));
    if (!("id" in op) && Array.isArray(cur)) throw new Error(`patch needs an id for a list at ${String(op.patch)}`); // not all rows, and never the object in the list's place
    if (!("id" in op)) return void this.put(seg, { ...(isObj(cur) ? cur : {}), ...patch });
    this.needList(cur, "patch with an id", op.patch);
    if (!this.has(cur, id, op.patch, act)) return;
    this.put(seg, (cur as unknown[]).map((r) => (isObj(r) && r.id === id ? this.holds(seg, owned({ ...r, ...patch }, r), r, op.submit === true) : r)));
  }

  private toggleOp(op: Op, event: Record<string, unknown>) {
    const seg = this.path(op.toggle, event), cur = this.get(seg);
    if (cur && typeof cur === "object") throw new Error(`toggle needs a yes/no value at ${String(op.toggle)}`);
    this.put(seg, !toBoolean(cur));
  }

  /** Reorder: the item with this id goes `by` places up (negative) or down. */
  private moveOp(op: Op, event: Record<string, unknown>, act: Act) {
    const seg = this.path(op.move, event), id = this.eval(op.id, event), cur = this.get(seg);
    this.needList(cur, "move", op.move);
    if (!Array.isArray(cur) || !this.has(cur, id, op.move, act)) return;
    const i = cur.findIndex((r) => isObj(r) && r.id === id), j = Math.max(0, Math.min(cur.length - 1, i + Math.trunc(Number(this.eval(op.by, event)) || 0)));
    if (i === j) return;
    const next = [...cur];
    next.splice(j, 0, ...next.splice(i, 1));
    this.put(seg, next);
  }

  private incOp(op: Op, event: Record<string, unknown>) {
    const seg = this.path(op.inc, event), cur = this.get(seg);
    if (cur && typeof cur === "object" || typeof cur === "string" && cur.trim() !== "" && Number.isNaN(Number(cur))) throw new Error(`inc needs a number at ${String(op.inc)}`);
    this.put(seg, (Number(cur) || 0) + ("by" in op ? Number(this.eval(op.by, event)) || 0 : 1));
  }

  private resetOp(op: Op, event: Record<string, unknown>) {
    const seg = this.path(op.reset, event);
    this.put(seg, clone(getAt(initialData(this.pkg), seg) ?? null)); // the watch's engine has no structuredClone
  }

  private goOp(op: Op, event: Record<string, unknown>) {
    const to = typeof op.go === "string" ? op.go : this.eval(op.go, event);
    if (typeof to !== "string" || !this.processor.getSurface(to)) throw new Error(`Unknown screen ${String(to)}`);
    if (to !== this.current) { saveUnsaved(); this.stack = [...this.stack, to]; }
  }

  private eachOp(op: Op, event: Record<string, unknown>, act: Act) {
    const items = this.eval(op.each, event), list = Array.isArray(items) ? items : [];
    const from = (i: number): void | Promise<void> => {
      for (; i < list.length; i++) {
        const wait = this.steps((op.do as Op[]) ?? [], { ...event, item: list[i], index: i }, act);
        if (wait) return wait.then(() => from(i + 1));
      }
    };
    return from(0);
  }

  private askOp(op: Op, event: Record<string, unknown>, act: Act) {
    if (!this.host.ask) throw new Error("AI is not connected — add a key in Utopia settings");
    this.asking.add(act.key!);
    return waitOn(act, this.host.ask(toDisplayString(this.eval(op.ask, event)))).then((answer) => {
      if (!op.into) return;
      const seg = this.path(op.into, event);
      this.put(seg, op.json ? this.vet(safeJson(answer), seg) : answer);
    });
  }

  /** Steps about to use the field a recording goes into (Save, Play, Cancel): the recording ends first and the field holds the new sound; if there is none, what it held before. */
  private heard(ops: Op[], first?: Promise<void>): Promise<void> | undefined {
    const id = this.pkg.utopia.id, tape = this.bare ? undefined : tapes.get(id);
    if (!tape || !(takes(ops, tape.seg, this.pkg.utopia.actions) || this.tooFar(ops, {}))) return first; // a tap that is about to be refused (the app is only read by now) still ends it: else Record could no longer turn the microphone off
    return (tape.ending ??= Promise.resolve(first).then(() => this.recorded(this.host.native!("record", { ...(isObj(tape.args) && tape.args), stop: true }), tape.seg, tape.args))
      .catch((e: Error) => (this.failures.push(e.message), this.host.failed?.("action", e.message), undefined))
      .then((sound) => {
        this.sound = sound;
        const held = this.data;
        if (sound !== undefined) this.put(tape.seg, sound);
        if (this.only && this.facts(this.data) !== this.facts(held)) this.data = held; // only read by now: a sound that can't be saved isn't shown as if it were
        this.show();
        this.persist();
      }));
  }
  /** The sound the steps now running ended a recording for; null: none was ended. */
  private sound: unknown = null;
  /** Said once those steps are done, when the sound is nowhere in the data: none came of it, or the form it was for was emptied. */
  private unkept() {
    const sound = this.sound;
    this.sound = null;
    if (sound === undefined || (sound !== null && !JSON.stringify(this.data).includes(JSON.stringify(sound)))) this.host.toast?.(w("The new recording wasn't kept"));
  }
  /** What Record answered, with the app's note of a recording that is going kept up to date. */
  private recorded(done: Promise<unknown>, seg: string[], args: unknown): Promise<unknown> {
    const id = this.pkg.utopia.id, over = () => {
      const t = tapes.get(id);
      tapes.delete(id);
      if (t && this.get(t.seg) === ON) this.put(t.seg, t.was);
    };
    return done.then((sound) => {
      if (sound !== ON) over();
      else if (!tapes.has(id)) tapes.set(id, { seg, was: this.get(seg), args });
      return sound;
    }, (e) => { over(); throw e; });
  }

  private nativeOp(op: Op, event: Record<string, unknown>, act: Act) {
    if (!this.host.native) throw new Error(`${String(op.native)} is not available here`);
    const kind = String(op.native);
    const args = "args" in op ? this.eval(op.args, event) : undefined;
    let done = this.host.native(kind, args);
    if (kind === "haptic") return void Promise.resolve(done).catch((e: Error) => this.note(e.message)); // a buzz answers nothing, and on a busy phone the save behind it waited for it
    if (kind === "record" && op.into && !this.bare) done = this.recorded(done, this.path(op.into, event), args);
    if (kind === "notify" || op.into) this.asking.add(act.key!);
    if (kind === "notify") { // a reminder that can't be set doesn't stop the save it came with, and one that is slow (the phone may be asking first) doesn't hold it back
      const slow = setTimeout(() => { if (!this.only) try { this.persist(); } catch { /* the save at the end says why */ } }, 500);
      done = Promise.resolve(done).finally(() => clearTimeout(slow)).catch((e: Error) => { if (e.name === "AbortError") throw e; act.refused = inWords(e); return undefined; });
    }
    return waitOn(act, done).then((result) => {
      if (!op.into) return;
      const seg = this.path(op.into, event);
      if (result === undefined) (act.kept ??= []).push([seg, this.get(seg)]); // cancelled: the steps after it see nothing, not the last pick; what was there comes back when the action ends
      this.put(seg, result);
    });
  }

  /** Another of the app's actions, its arguments at /$event/<name>. */
  private callOp(op: Op, event: Record<string, unknown>, act: Act) {
    const ops = this.pkg.utopia.actions?.[String(op.call)], d = (act.depth ?? 0) + 1;
    if (!Array.isArray(ops)) throw new Error(`call: no action ${String(op.call)}`);
    if (d > LIMITS.depth) throw new Error(`call: actions calling actions more than ${LIMITS.depth} deep (does an action call itself without end?)`);
    const args = this.eval(op.args, event);
    act.depth = d;
    const wait = this.steps(ops, isObj(args) ? args : {}, act), up = () => void (act.depth = d - 1);
    return wait ? wait.then(up) : up();
  }
}

/** An answer for a list: a list (or an object whose only field is one), objects only, known fields only (id always kept); with no shape, items stay as they are. */
const fitList = (answer: unknown, shape: Shape | undefined): Record<string, unknown>[] | undefined => {
  const keys = isObj(answer) ? Object.keys(answer) : [];
  const list = Array.isArray(answer) ? answer : keys.length === 1 && Array.isArray((answer as Record<string, unknown>)[keys[0]]) ? (answer as Record<string, unknown[]>)[keys[0]] : undefined;
  const fit = (o: Record<string, unknown>) => ({ id: newId(), ...(shape ? Object.fromEntries(Object.entries(o).filter(([k]) => k === "id" || Object.hasOwn(shape, k)).map(([k, x]) => [k, coerce(x, shape[k])])) : o) });
  // with no shape there is nothing to check items against, so a plain list (of names, say) stays
  const items = shape ? list?.filter(isObj).map(fit) : list?.map((x) => (isObj(x) ? fit(x) : x));
  return items?.length ? items : undefined;
};

const safeJson = (s: string) => {
  try {
    return JSON.parse(s.replace(/^```(?:json)?|```$/gm, "").trim());
  } catch {
    return s;
  }
};
