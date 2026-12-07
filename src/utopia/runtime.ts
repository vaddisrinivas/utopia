import { A2UI_VERSION, MessageProcessor, ROOT_SCOPE, evaluate, formatString, getAt, parsePointer, setAt, toBoolean, toDisplayString, type A2uiError, type ActionMessage, type EvalContext, type JsonObject } from "../a2ui";
import { initialData, surfaces, utopiaCatalogSpec, type Op, type UtopiaPackage } from "./package";

/** What the device provides to a running app. Everything is optional; missing pieces fail soft with a toast. */
export type RuntimeHost = {
  save?(data: JsonObject): void;
  toast?(message: string): void;
  ask?(prompt: string): Promise<string>;
  native?(kind: string, args: unknown): Promise<unknown>;
  /** Other apps' shared data, mounted read-only at /$apps/<app>/<key> (see `utopia.uses`). */
  linked?(): JsonObject;
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Saved data over the app's defaults at every depth: an update's new settings appear, what you saved wins. */
const fill = (base: unknown, mine: unknown): unknown =>
  isObj(base) && isObj(mine) ? Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(mine)])].map((k) => [k, k in mine ? fill(base[k], mine[k]) : base[k]])) : mine === undefined ? base : mine;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/**
 * Runs one package: one shared data store across the app's surfaces, a navigation stack,
 * computed paths, and the local agent that answers A2UI events with `utopia.actions` ops.
 */
export class AppRuntime {
  readonly processor: MessageProcessor;
  readonly errors: A2uiError[] = [];
  /** op / computed failures (also toasted); the admission gate requires none */
  readonly failures: string[] = [];
  data: JsonObject;
  stack: string[];
  private syncing = false;

  constructor(readonly pkg: UtopiaPackage, saved: JsonObject | undefined, private host: RuntimeHost = {}) {
    this.processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec], limits: { componentsPerSurface: 400 }, onError: (e) => this.errors.push(e) });
    this.processor.process(pkg.messages);
    this.data = { ...(fill(initialData(pkg), saved ?? {}) as JsonObject), ...(host.linked ? { $apps: host.linked() } : {}) };
    this.stack = [surfaces(pkg)[0]];
    this.sync();
    this.processor.subscribe(() => {
      const d = this.processor.getSurface(this.current)?.data;
      if (this.syncing || !d || d === this.data) return;
      this.data = d;
      this.sync();
    });
  }

  /** Another app's shared data changed: remount it and recompute. */
  relink() {
    if (!this.host.linked) return;
    this.data = { ...this.data, $apps: this.host.linked() };
    this.sync();
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  /** Push the store (with fresh computed values) into the visible surface, then persist. */
  private sync() {
    for (const [path, expr] of Object.entries(this.pkg.utopia.computed ?? {})) {
      const value = this.tryEval(expr, {});
      const seg = parsePointer(path);
      try {
        if (seg?.length && JSON.stringify(getAt(this.data, seg)) !== JSON.stringify(value)) this.data = setAt(this.data, seg, value ?? null);
      } catch (e) {
        this.failures.push(`computed ${path}: ${(e as Error).message}`);
      }
    }
    this.syncing = true;
    this.processor.process({ version: A2UI_VERSION, updateDataModel: { surfaceId: this.current, path: "/", value: this.data } });
    this.syncing = false;
    const { $apps: _, ...own } = this.data; // linked data is never saved into this app
    this.host.save?.(own);
  }

  /** A2UI event → local agent. Returns when every op (including async native/AI ops) is done. */
  async onAction(message: ActionMessage) {
    const { name, context } = message.action;
    if (name === "go") return this.run([{ go: context.to }], context);
    if (name === "back") return this.run([{ back: true }], context);
    const ops = this.pkg.utopia.actions?.[name];
    if (!ops) return this.host.toast?.(`No handler for “${name}”`);
    await this.run(ops, context);
  }

  async run(ops: Op[], event: Record<string, unknown>) {
    for (const op of ops) {
      try {
        await this.step(op, event);
      } catch (e) {
        this.failures.push((e as Error).message);
        this.host.toast?.((e as Error).message);
        break;
      }
      this.sync();
    }
  }

  private ctx(event: Record<string, unknown>): EvalContext {
    return { data: { ...this.data, $event: event }, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions };
  }
  private eval = (v: unknown, event: Record<string, unknown>) => evaluate(v, this.ctx(event));
  private tryEval(v: unknown, event: Record<string, unknown>) {
    try {
      return this.eval(v, event);
    } catch {
      return undefined;
    }
  }
  private path(p: unknown, event: Record<string, unknown>) {
    const s = typeof p === "string" && p.includes("${") ? formatString(p, this.ctx(event)) : p;
    const seg = typeof s === "string" ? parsePointer(s) : null;
    if (!seg?.length) throw new Error(`Bad path ${String(p)}`);
    return seg;
  }
  private get = (seg: string[]) => getAt(this.data, seg);
  private put = (seg: string[], v: unknown) => (this.data = setAt(this.data, seg, v ?? null));

  private async step(op: Op, event: Record<string, unknown>): Promise<void> {
    const v = (k: string) => this.eval(op[k], event);
    if ("set" in op) return void this.put(this.path(op.set, event), v("to"));
    if ("add" in op) {
      const seg = this.path(op.add, event);
      let item = v("item");
      if (isObj(item)) item = { id: uid(), at: new Date().toISOString(), ...item };
      const cur = this.get(seg);
      const arr = Array.isArray(cur) ? cur : [];
      return void this.put(seg, op.top ? [item, ...arr] : [...arr, item]);
    }
    if ("remove" in op) {
      const seg = this.path(op.remove, event);
      if (!("id" in op)) return void this.put(seg, null);
      const id = v("id");
      const cur = this.get(seg);
      return void this.put(seg, Array.isArray(cur) ? cur.filter((r) => !(isObj(r) && r.id === id)) : cur);
    }
    if ("patch" in op) {
      const seg = this.path(op.patch, event);
      const id = v("id"), patch = v("with");
      const cur = this.get(seg);
      if (!isObj(patch)) throw new Error("patch needs a `with` object");
      if (!("id" in op)) return void this.put(seg, { ...(isObj(cur) ? cur : {}), ...patch });
      return void this.put(seg, Array.isArray(cur) ? cur.map((r) => (isObj(r) && r.id === id ? { ...r, ...patch } : r)) : cur);
    }
    if ("toggle" in op) {
      const seg = this.path(op.toggle, event);
      return void this.put(seg, !toBoolean(this.get(seg)));
    }
    if ("move" in op) { // reorder: the item with this id goes `by` places up (negative) or down
      const seg = this.path(op.move, event), id = v("id"), cur = this.get(seg);
      if (!Array.isArray(cur)) return;
      const i = cur.findIndex((r) => isObj(r) && r.id === id), j = Math.max(0, Math.min(cur.length - 1, i + Math.trunc(Number(v("by")) || 0)));
      if (i < 0 || i === j) return;
      const next = [...cur];
      next.splice(j, 0, ...next.splice(i, 1));
      return void this.put(seg, next);
    }
    if ("inc" in op) {
      const seg = this.path(op.inc, event);
      return void this.put(seg, (Number(this.get(seg)) || 0) + ("by" in op ? Number(v("by")) || 0 : 1));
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
      const items = v("each");
      for (const [index, item] of (Array.isArray(items) ? items : []).entries()) await this.run((op.do as Op[]) ?? [], { ...event, item, index });
      return;
    }
    if ("if" in op) return this.run(((toBoolean(v("if")) ? op.then : op.else) as Op[] | undefined) ?? [], event);
    if ("toast" in op) return void this.host.toast?.(toDisplayString(v("toast")));
    if ("ask" in op) {
      if (!this.host.ask) throw new Error("AI is not connected — add a key in Utopia settings");
      const answer = await this.host.ask(toDisplayString(v("ask")));
      return void (op.into && this.put(this.path(op.into, event), op.json ? safeJson(answer) : answer));
    }
    if ("native" in op) {
      if (!this.host.native) throw new Error(`${String(op.native)} is not available here`);
      const result = await this.host.native(String(op.native), "args" in op ? v("args") : undefined);
      return void (op.into && result !== undefined && this.put(this.path(op.into, event), result));
    }
    throw new Error(`Unknown op ${Object.keys(op)[0]}`);
  }
}

const safeJson = (s: string) => {
  try {
    return JSON.parse(s.replace(/^```(?:json)?|```$/gm, "").trim());
  } catch {
    return s;
  }
};
