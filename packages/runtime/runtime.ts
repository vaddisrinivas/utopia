import { A2UI_VERSION, MessageProcessor, ROOT_SCOPE, evaluate, formatString, getAt, parsePointer, setAt, toBoolean, toDisplayString, type A2uiError, type A2uiFunction, type ActionMessage, type EvalContext, type JsonObject } from "@utopia/a2ui";
import { myName } from "@utopia/util/profile";
import { limit } from "@utopia/net/build";
import { blockMap, expandMessages } from "@utopia/spec/src/blocks";
import { newId } from "@utopia/util/id";
import { isStepList, migrateData } from "@utopia/spec/src/migrate";
import { flat, impact, modelOf, problems, sameRow, without } from "./model";
import { appFunctions } from "./functions";
import { live } from "@utopia/blocks/notionLive";
import { runSandboxed } from "./toolhost";
import { coerce, computedOrder, DATA_OPS, DATA_VERSION, dataVersionOf, initialData, LIMITS, migrationsDue, ownData, shapeOf, surfaces, type Shape, type Op, type UtopiaPackage, appStrings, catalogFor } from "./package";

/** What the device provides to a running app. Everything is optional; missing pieces fail soft with a toast. */
export type RuntimeHost = {
  save?(data: JsonObject): void;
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
  /** The language the app's own `strings` are read in (default English). */
  lang?: string;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Saved data over the app's defaults at every depth: an update's new settings appear, what you saved wins. */
const fill = (base: unknown, mine: unknown): unknown =>
  isObj(base) && isObj(mine) ? Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(mine)])].map((k) => [k, k in mine ? fill(base[k], mine[k]) : base[k]])) : mine === undefined ? base : mine;
/** Stops a runaway loop (nested each) from freezing the app; real actions use a handful of steps. */
const MAX_STEPS = 5000;
/** One top-level action, shared by its nested `if` / `each` runs; or a migration, which only changes data and walks every saved item, so it gets more steps. */
type Act = { awaited: boolean; steps: number; migrating?: boolean; depth?: number; since?: number };
/** Time one stretch of steps may run without waiting on the device or AI (ms): a runaway loop of slow ops stops with a message instead of freezing the app. */
const MAX_RUN_MS = 4000;
/** Waiting on the device or AI lets the person type meanwhile: from here a failure keeps what happened rather than roll back over them. */
const waitOn = <T>(act: Act, p: T | Promise<T>) => ((act.awaited = true), Promise.resolve(p).finally(() => void (act.since = undefined))); // time spent waiting isn't the app's: the clock restarts after it

/**
 * Runs one package: one shared data store across the app's surfaces, a navigation stack,
 * computed paths, and the local agent that answers A2UI events with `utopia.actions` ops.
 */
/** How an action went, for whoever ran it (a link, MCP, another app): ok; partial (stopped halfway, what ran before the stop is kept); rejected (nothing changed: a rule said no or it failed before any device or AI step); cancelled (the person or a timeout stopped it). */
export type Result = { status: "ok" | "partial" | "rejected" | "cancelled"; errors: string[] };

export class AppRuntime {
  readonly processor: MessageProcessor;
  readonly errors: A2uiError[] = [];
  /** op failures (also toasted) and computed ones (once per path); the admission gate requires none */
  readonly failures: string[] = [];
  data: JsonObject;
  stack: string[];
  private syncing = false;
  /** The action running now, by name (the optional `by` field of a list takes it). */
  private by = "";
  /** computed values in dependency order, so one that reads another sees its fresh result */
  private readonly computed: [path: string, seg: string[], expr: unknown][];
  private readonly failed = new Set<string>();
  private seenPages: unknown;
  /** the built-ins plus the app's own `utopia.functions` */
  private readonly fns: Readonly<Record<string, A2uiFunction>>;

  /** `bare`: the data only, no screens built (see `values`). */
  constructor(readonly pkg: UtopiaPackage, saved: JsonObject | undefined, private host: RuntimeHost = {}, private readonly bare = false) {
    const computed = pkg.utopia.computed ?? {};
    this.computed = computedOrder(computed).order.flatMap<[string, string[], unknown]>((path) => { const seg = parsePointer(path); return seg?.length ? [[path, seg, computed[path]]] : []; });
    const base = catalogFor(pkg.utopia);
    this.fns = { ...base.functions, ...appFunctions(pkg.utopia.functions, base.functions) };
    this.processor = new MessageProcessor({ catalogs: [{ ...base, functions: this.fns }], limits: { componentsPerSurface: 400 }, onError: (e) => this.errors.push(e) });
    if (!bare) this.processor.process(expandMessages(pkg.messages, blockMap(pkg.utopia.blocks))); // custom building blocks → built-in components (renderer/blocks.ts)
    const mine = saved ? this.migrate(saved) : {}, data = fill(initialData(pkg), mine) as JsonObject;
    if (saved && !(DATA_VERSION in mine)) delete data[DATA_VERSION]; // unversioned data a migration failed on stays unversioned, so it's tried again
    this.data = { ...data, ...this.mounts() };
    this.stack = [surfaces(pkg)[0]];
    this.sync();
    this.processor.subscribe(() => {
      const d = this.processor.getSurface(this.current)?.data;
      if (this.syncing || !d || d === this.data) return;
      this.data = d;
      this.sync();
    });
  }

  /**
   * Saved data brought up to the app's dataVersion before defaults fill it: each migration it hasn't had, once, in order.
   * All or nothing: ops never change what they read (setAt copies), so on a failure `saved` is still as it was and the app opens on it.
   * The save after it changes $version, so History keeps the data as it was first (library.save).
   */
  private migrate(saved: JsonObject): JsonObject {
    const from = Number(saved[DATA_VERSION]) || 0, to = dataVersionOf(this.pkg), act: Act = { awaited: false, steps: 0, migrating: true };
    if (to <= from) return saved; // up to date, or saved by a newer version of the app
    let at = from;
    try {
      const due = migrationsDue(this.pkg, from);
      if (due.length && due.every(([, s]) => isStepList(s))) { // declarative steps (ADR 0066): idempotent, with the old shape kept as $backup until a sync finishes
        const r = migrateData(saved, { version: to, steps: Object.fromEntries(due.map(([n, s]) => [String(n), s as never])) });
        if (!r.ok) throw new Error(String(r.text).replace(/^.*?: /, ""));
        return r.data as JsonObject;
      }
      this.data = saved;
      for (const [n, ops] of due) {
        at = n;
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

  /** Another app's shared data changed: remount it and recompute. */
  relink() {
    if (!this.host.linked && !this.host.sys) return;
    this.data = { ...this.data, ...this.mounts() };
    this.sync();
  }

  private mounts(): JsonObject {
    return { $me: { name: myName() }, ...(this.host.linked ? { $apps: this.host.linked() } : {}), ...(this.host.sys ? { $sys: this.host.sys() } : {}), ...(Object.keys(modelOf(this.pkg.utopia)).length ? { $model: modelOf(this.pkg.utopia) as unknown as JsonObject } : {}), ...(this.pkg.utopia.session ? { $session: this.pkg.utopia.session as unknown as JsonObject } : {}), ...(this.pkg.utopia.strings ? { $t: appStrings(this.pkg.utopia, this.host.lang ?? "en") } : {}) }; // $t: the app's own words, read by t()
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  /** A change outside an action (opening, linked data, a field the person typed in): show it and save it. */
  private sync() {
    this.show();
    this.persist();
  }

  /** Push the store (with fresh computed values) into the visible surface. */
  private show() {
    const lv = live(this.data, this.seenPages); // Notes' databases and synced blocks (N3): worked out again for the notes that changed
    this.data = lv.data as JsonObject; this.seenPages = lv.pages;
    for (const [path, seg, expr] of this.computed) {
      const value = this.compute(path, expr);
      try {
        const old = getAt(this.data, seg), rows = Array.isArray(old) && Array.isArray(value) && old.length === value.length && old.every((r, i) => r === value[i]); // the same rows (a sort or filter hands back the data's own): no need to serialise a 100,000-row list twice
        if (!rows && JSON.stringify(old) !== JSON.stringify(value)) this.data = setAt(this.data, seg, value ?? null);
      } catch (e) {
        this.fail(path, e);
      }
    }
    if (this.bare) return;
    this.syncing = true;
    this.processor.process({ version: A2UI_VERSION, updateDataModel: { surfaceId: this.current, path: "/", value: this.data } });
    this.syncing = false;
  }

  private persist() {
    const own = ownData(this.data); // linked data, the declared model and the app's own words are never saved into its data
    if (this.host.sys) delete own.$sys; // nor a system app's view of Utopia; any other app's own "$sys" key is its data
    this.host.save?.(own);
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
    this.put(seg, value);
    this.sync();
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

  /** One top-level action: shown after every step, saved once at the end; a failure before any device or AI call undoes it all. */
  async run(ops: Op[], event: Record<string, unknown>): Promise<Result> {
    const act: Act = { awaited: false, steps: 0 }, data = this.data, stack = this.stack, t0 = Date.now(), by = this.by;
    let result: Result = { status: "ok", errors: [] };
    try {
      await this.steps(ops, event, act);
    } catch (e) {
      const reason = (e as Error).message;
      result = { status: (e as Error).name === "AbortError" ? "cancelled" : act.awaited ? "partial" : "rejected", errors: [reason] };
      this.failures.push(reason);
      this.host.failed?.("action", reason);
      if (!act.awaited) {
        this.data = data;
        this.stack = stack;
        this.show();
        this.host.timed?.(by, Date.now() - t0);
        return void this.host.toast?.(reason), result;
      }
      this.host.toast?.(`Stopped halfway: ${reason}`);
    }
    this.persist();
    this.host.timed?.(by, Date.now() - t0);
    return result;
  }

  /** Ops in order, each shown as it lands: at once while they only change data (so a migration runs before the app opens), through a promise from the first that waits on the device or AI. */
  private steps(ops: Op[], event: Record<string, unknown>, act: Act, from = 0): void | Promise<void> {
    for (let i = from; i < ops.length; i++) {
      const wait = this.step(ops[i], event, act);
      if (wait) return wait.then(() => (this.show(), this.steps(ops, event, act, i + 1)));
      if (!act.migrating) this.show();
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
    if (this.failed.has(path)) return;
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
  private drop(key: string, id: unknown) {
    const model = modelOf(this.pkg.utopia), { blocked } = impact(model, this.data, key, String(id));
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

  /** App-supplied JS in the assistant's sandbox (toolhost.ts): no network, no device; sees only `args`; its returned JSON goes into `into`. Bounded by LIMITS. */
  private script(op: Op, args: unknown, act: Act, event: Record<string, unknown>) {
    const seg = this.path(op.into, event);
    let out = "";
    const run = runSandboxed(`__done((function () {\n${String(op.script)}\n})())`, { args: JSON.parse(JSON.stringify(args ?? null)), __done: (x: unknown) => void (out = JSON.stringify(x) ?? "") }, () => false, { maxMs: LIMITS.scriptMs });
    if (!run) throw new Error("scripts aren't available here: this Utopia has no sandbox");
    return waitOn(act, run).then((r) => {
      if (r.error) throw new Error(`script: ${String((r.error as Error)?.message ?? r.error)}`);
      if (!out) throw new Error("script: it must return a value");
      if (out.length > LIMITS.scriptKB * 1024) throw new Error(`script: its answer is over ${LIMITS.scriptKB} KB; return less (a summary, not the whole list)`);
      this.put(seg, JSON.parse(out));
    });
  }

  /** The list a record op changes: a top-level list that holds rows (screen state like a draft or a tab is not a record). */
  private recordOf(op: Op, event: Record<string, unknown>): { collection: string; id?: string } | undefined {
    const k = ["add", "remove", "patch", "move", "set", "inc", "toggle", "reset"].find((x) => x in op);
    if (!k) return;
    let seg: string[];
    try { seg = this.path(op[k], event); } catch { return; }
    const list = Array.isArray(this.get([seg[0]]));
    if (!list || (seg.length === 1 && ["set", "inc", "toggle"].includes(k))) return; // the list as a whole is not one row
    const id = "id" in op ? this.eval(op.id, event) : seg[1];
    return { collection: seg[0], ...(id != null && { id: String(id) }) };
  }
  private step(op: Op, event: Record<string, unknown>, act: Act): void | Promise<void> {
    const rec = this.host.record && !act.migrating ? this.recordOf(op, event) : undefined;
    if (!rec) return this.apply(op, event, act);
    return this.host.record!(rec.collection, rec.id).then((no) => { if (no) throw new Error(no); return this.apply(op, event, act); });
  }
  private apply(op: Op, event: Record<string, unknown>, act: Act): void | Promise<void> {
    if (++act.steps > (act.migrating ? MAX_STEPS * 100 : Math.min(MAX_STEPS, limit("actionsPerRun") ?? MAX_STEPS))) throw new Error("This action is doing too much");
    if (performance.now() - (act.since ??= performance.now()) > MAX_RUN_MS * (act.migrating ? 10 : 1)) throw new Error("This action is taking too long");
    if (act.migrating && !DATA_OPS.some((k) => k in op)) throw new Error(`a migration can't ${Object.keys(op)[0]}`);
    const v = (k: string) => this.eval(op[k], event);
    if ("set" in op) return void this.put(this.path(op.set, event), v("to"));
    if ("add" in op) {
      const seg = this.path(op.add, event);
      let item = v("item");
      if (isObj(item)) item = { id: newId(), at: new Date().toISOString(), ...(this.by && this.pkg.utopia.lists?.[seg[0]]?.by && { by: this.by }), ...item }; // a list that declares a `by` field says which action made each item
      if (isObj(item)) item = this.holds(seg, item, undefined, op.submit === true);
      const cur = this.get(seg);
      if (cur != null && !Array.isArray(cur)) throw new Error(`add needs a list at ${String(op.add)}`);
      const arr = Array.isArray(cur) ? cur : [];
      if (seg.length === 1 && modelOf(this.pkg.utopia)[seg[0]]?.kind === "set" && isObj(item) && arr.some((r) => isObj(r) && sameRow(r, item as Record<string, unknown>))) return; // a set already has it
      return void this.put(seg, op.top ? [item, ...arr] : [...arr, item]);
    }
    if ("remove" in op) {
      const seg = this.path(op.remove, event);
      const cur = this.get(seg);
      if (!("id" in op)) {
        if (Array.isArray(cur) && op.all !== true) throw new Error(`remove needs an id (or "all": true to empty the list) at ${String(op.remove)}`);
        if (Array.isArray(cur) && seg.length === 1) cur.forEach((r) => isObj(r) && this.drop(seg[0], r.id)); // every row through its delete rules; the list itself stays
        return void this.put(seg, this.guarded(seg) ? [] : null);
      }
      const id = v("id");
      if (cur == null) return; // nothing there yet: nothing to remove
      if (!Array.isArray(cur)) throw new Error(`remove with an id needs a list at ${String(op.remove)}`);
      if (this.guarded(seg)) return void this.drop(seg[0], id);
      return void this.put(seg, cur.filter((r) => !(isObj(r) && r.id === id)));
    }
    if ("patch" in op) {
      const seg = this.path(op.patch, event);
      const id = v("id"), patch = v("with");
      const cur = this.get(seg);
      if (!isObj(patch)) throw new Error("patch needs a `with` object");
      if (!("id" in op)) return void this.put(seg, { ...(isObj(cur) ? cur : {}), ...patch });
      if (cur == null) return;
      if (!Array.isArray(cur)) throw new Error(`patch with an id needs a list at ${String(op.patch)}`);
      return void this.put(seg, cur.map((r) => (isObj(r) && r.id === id ? this.holds(seg, { ...r, ...patch }, r, op.submit === true) : r)));
    }
    if ("toggle" in op) {
      const seg = this.path(op.toggle, event);
      const cur = this.get(seg);
      if (cur && typeof cur === "object") throw new Error(`toggle needs a yes/no value at ${String(op.toggle)}`);
      return void this.put(seg, !toBoolean(cur));
    }
    if ("move" in op) { // reorder: the item with this id goes `by` places up (negative) or down
      const seg = this.path(op.move, event), id = v("id"), cur = this.get(seg);
      if (cur == null) return;
      if (!Array.isArray(cur)) throw new Error(`move needs a list at ${String(op.move)}`);
      const i = cur.findIndex((r) => isObj(r) && r.id === id), j = Math.max(0, Math.min(cur.length - 1, i + Math.trunc(Number(v("by")) || 0)));
      if (i < 0 || i === j) return;
      const next = [...cur];
      next.splice(j, 0, ...next.splice(i, 1));
      return void this.put(seg, next);
    }
    if ("inc" in op) {
      const seg = this.path(op.inc, event);
      const cur = this.get(seg);
      if (cur && typeof cur === "object" || typeof cur === "string" && cur.trim() !== "" && Number.isNaN(Number(cur))) throw new Error(`inc needs a number at ${String(op.inc)}`);
      return void this.put(seg, (Number(cur) || 0) + ("by" in op ? Number(v("by")) || 0 : 1));
    }
    if ("reset" in op) {
      const seg = this.path(op.reset, event);
      return void this.put(seg, structuredClone(getAt(initialData(this.pkg), seg) ?? null));
    }
    if ("go" in op) {
      const to = typeof op.go === "string" ? op.go : v("go");
      if (typeof to !== "string" || !this.processor.getSurface(to)) throw new Error(`Unknown screen ${String(to)}`);
      if (to !== this.current) this.stack = [...this.stack, to];
      return;
    }
    if ("back" in op) return void (this.stack.length > 1 && (this.stack = this.stack.slice(0, -1)));
    if ("each" in op) {
      const items = v("each"), list = Array.isArray(items) ? items : [];
      const from = (i: number): void | Promise<void> => {
        for (; i < list.length; i++) {
          const wait = this.steps((op.do as Op[]) ?? [], { ...event, item: list[i], index: i }, act);
          if (wait) return wait.then(() => from(i + 1));
        }
      };
      return from(0);
    }
    if ("if" in op) return this.steps(((toBoolean(v("if")) ? op.then : op.else) as Op[] | undefined) ?? [], event, act);
    if ("toast" in op) return void this.host.toast?.(toDisplayString(v("toast")));
    if ("ask" in op) {
      if (!this.host.ask) throw new Error("AI is not connected — add a key in Utopia settings");
      return waitOn(act, this.host.ask(toDisplayString(v("ask")))).then((answer) => {
        if (!op.into) return;
        const seg = this.path(op.into, event);
        this.put(seg, op.json ? this.vet(safeJson(answer), seg) : answer);
      });
    }
    if ("native" in op) {
      if (!this.host.native) throw new Error(`${String(op.native)} is not available here`);
      return waitOn(act, this.host.native(String(op.native), "args" in op ? v("args") : undefined)).then((result) => void (op.into && result !== undefined && this.put(this.path(op.into, event), result)));
    }
    if ("call" in op) { // another of the app's actions, its arguments at /$event/<name>
      const ops = this.pkg.utopia.actions?.[String(op.call)], d = (act.depth ?? 0) + 1;
      if (!Array.isArray(ops)) throw new Error(`call: no action ${String(op.call)}`);
      if (d > LIMITS.depth) throw new Error(`call: actions calling actions more than ${LIMITS.depth} deep (does an action call itself without end?)`);
      const args = v("args");
      act.depth = d;
      const wait = this.steps(ops, isObj(args) ? args : {}, act), up = () => void (act.depth = d - 1);
      return wait ? wait.then(up) : up();
    }
    if ("script" in op) return this.script(op, v("args"), act, event);
    throw new Error(`Unknown op ${Object.keys(op)[0]}`);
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
