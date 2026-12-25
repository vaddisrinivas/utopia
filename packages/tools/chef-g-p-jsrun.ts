 
import { parse as acorn } from "acorn";

type Node = { type: string; start: number; end: number; [k: string]: any };
const parse = (src: string, sourceType: "script" | "module") => acorn(src, { ecmaVersion: "latest", sourceType, allowHashBang: true }) as unknown as Node;

// A sandboxed JavaScript interpreter over the ESTree from acorn: closures, classes (fields, private members, super),
// destructuring, generators, async/await with a virtual timer queue, and a Node-style console.

type Sig = { await: any } | { yield: any };
type Gen<T = any> = Generator<Sig, T, any>;
type C = { k: "normal" | "break" | "continue" | "return"; v?: any; label?: string };
type Ctx = { thisValue: any; thisInit: boolean; newTarget: any; home: any; fnArgs: any[]; derived?: { parent: any; init: (o: any) => void } };
type Binding = { value: any; kind: string; init: boolean };
type Priv = { kind: "field" | "method" | "get" | "set"; value?: any; get?: any; set?: any; store: WeakMap<object, Map<string, any>> };

class Halt extends Error {}
class Short {} // optional chain short-circuit
const NORMAL: C = { k: "normal" };
const SAFE_GLOBALS = ["Math", "JSON", "Date", "Array", "Object", "String", "Number", "Boolean", "Symbol", "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "Promise", "RegExp", "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "EvalError", "URIError", "AggregateError", "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI", "BigInt", "Infinity", "NaN", "Reflect", "Proxy", "ArrayBuffer", "SharedArrayBuffer", "DataView", "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array", "Intl", "TextEncoder", "TextDecoder", "atob", "btoa", "structuredClone", "escape", "unescape"];
const DANGER = new Set<any>([Function, (async () => undefined).constructor, Object.getPrototypeOf(function* () { /* generator prototype probe */ }).constructor, globalThis, (globalThis as any).eval].filter(Boolean));
const guard = <T,>(v: T): T => { if (DANGER.has(v)) throw new TypeError("Access to the Function constructor and the real global object is blocked in the playground"); return v; };

class Scope {
  vars = new Map<string, Binding>();
  privates?: Map<string, Priv>;
  constructor(public parent: Scope | null, public ctx: Ctx) {}
  find(name: string): Binding | undefined { for (let s: Scope | null = this; s; s = s.parent) { const b = s.vars.get(name); if (b) return b; } return undefined; }
  private_(name: string): Priv { for (let s: Scope | null = this; s; s = s.parent) { const p = s.privates?.get(name); if (p) return p; } throw new SyntaxError(`Private field '#${name}' must be declared in an enclosing class`); }
  declare(name: string, kind: string, value?: any, init = true) { this.vars.set(name, { value, kind, init }); }
}

const patternNames = (p: Node | null): string[] => !p ? [] : p.type === "Identifier" ? [p.name] : p.type === "ObjectPattern" ? p.properties.flatMap((q: Node) => patternNames(q.type === "RestElement" ? q.argument : q.value)) : p.type === "ArrayPattern" ? p.elements.flatMap(patternNames) : p.type === "AssignmentPattern" ? patternNames(p.left) : p.type === "RestElement" ? patternNames(p.argument) : [];
const VAR_BODIES: Record<string, (s: Node) => Node[]> = {
  IfStatement: (s) => [s.consequent, s.alternate], ForStatement: (s) => [s.init, s.body], ForInStatement: (s) => [s.left, s.body], ForOfStatement: (s) => [s.left, s.body],
  WhileStatement: (s) => [s.body], DoWhileStatement: (s) => [s.body], LabeledStatement: (s) => [s.body], BlockStatement: (s) => s.body,
  TryStatement: (s) => [s.block, s.handler?.body, s.finalizer], SwitchStatement: (s) => s.cases.flatMap((c: Node) => c.consequent),
};
function varNames(stmts: Node[], out: string[] = []): string[] {
  for (const s of stmts) {
    if (!s) continue;
    if (s.type === "VariableDeclaration") { if (s.kind === "var") s.declarations.forEach((d: Node) => out.push(...patternNames(d.id))); }
    else if (VAR_BODIES[s.type]) varNames(VAR_BODIES[s.type](s), out);
  }
  return out;
}

const BINOPS: Record<string, (a: any, b: any) => any> = {
  "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b, "**": (a, b) => a ** b,
  "==": (a, b) => a == b, "!=": (a, b) => a != b, "===": (a, b) => a === b, "!==": (a, b) => a !== b, // eslint-disable-line eqeqeq
  "<": (a, b) => a < b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, ">=": (a, b) => a >= b,
  "<<": (a, b) => a << b, ">>": (a, b) => a >> b, ">>>": (a, b) => a >>> b, "&": (a, b) => a & b, "|": (a, b) => a | b, "^": (a, b) => a ^ b,
  in: (a, b) => { if (b === null || typeof b !== "object" && typeof b !== "function") throw new TypeError(`Cannot use 'in' operator to search for '${String(a)}' in ${b}`); return a in b; },
  instanceof: (a, b) => { if (typeof b !== "function") throw new TypeError("Right-hand side of 'instanceof' is not callable"); return a instanceof b; },
};
function binop(op: string, a: any, b: any): any {
  if (!BINOPS[op]) throw new SyntaxError(`Unknown operator ${op}`);
  return BINOPS[op](a, b);
}

const UNARY: Record<string, (v: any) => any> = { "!": (v) => !v, "-": (v) => -v, "+": (v) => +v, "~": (v) => ~v, typeof: (v) => typeof v, void: () => undefined };
/** `&&`, `||` and `??` (and their `=` forms): true when the left value is the answer and the right side is not run. */
const settled = (op: string, a: any) => (op.startsWith("&&") ? !a : op.startsWith("||") ? !!a : a !== null && a !== undefined);

export type RunResult = { output: string[]; value?: string; error?: unknown };

/** `globals`: extra names the program sees (a host API); `busy`: true while a host call is still running, so the run waits for it. */
export async function runJs(code: string, opt: { maxSteps?: number; maxMs?: number; globals?: Record<string, unknown>; busy?: () => boolean } = {}): Promise<RunResult> {
  const maxSteps = opt.maxSteps ?? 20_000_000, maxMs = opt.maxMs ?? 10_000, t0 = Date.now();
  const output: string[] = [], classes = new WeakSet<any>(), templates = new WeakMap<Node, any>();
  let steps = 0, halted: Halt | null = null;
  const src = code;
  const step = () => {
    if (halted) throw halted;
    if (++steps > maxSteps) throw (halted = new Halt("Execution stopped: too many steps (is there an infinite loop?)"));
    if (!(steps & 0xfff) && Date.now() - t0 > maxMs) throw (halted = new Halt(`Execution stopped: over ${maxMs / 1000}s`));
  };
  const text = (n: Node) => src.slice(n.start, n.end);

  // ----- drivers -----
  const runSync = (g: Gen) => { const r = g.next(); if (!r.done) throw new SyntaxError("await/yield is only valid in async functions and generators"); return r.value; };
  // A promise rejected with no stack left ends a Node process: an async call starts only with this much to spare.
  const room = (n: number): number => n && room(n - 1);
  const runAsync = (g: Gen) => {
    try { room(1000); } catch (e) { return Promise.reject(e); }
    return settle(g);
  };
  const settle = (g: Gen) => new Promise((res, rej) => {
    const go = (method: "next" | "throw", arg?: any) => {
      let r: IteratorResult<Sig, any>;
      try { r = g[method](arg); } catch (e) { rej(e); return; }
      if (r.done) res(r.value);
      else if ("await" in r.value) Promise.resolve(r.value.await).then((v) => go("next", v), (e) => go("throw", e));
      else go("throw", new SyntaxError("yield is not supported in async functions here"));
    };
    go("next");
  });
  function runGen(g: Gen) {
    return (function* host(): Generator<any, any, any> {
      let r = g.next();
      while (!r.done) {
        if ("await" in r.value) throw new SyntaxError("await in a non-async generator");
        let sent: any;
        try { sent = yield r.value.yield; } catch (e) { r = g.throw(e); continue; }
        r = g.next(sent);
      }
      return r.value;
    })();
  }

  // ----- functions -----
  function invoke(fn: Node, closure: Scope, ctx: Ctx, args: any[], self: any): any {
    const body = function* (): Gen {
      const scope = new Scope(closure, ctx);
      if (fn.id && fn.type === "FunctionExpression") scope.declare(fn.id.name, "const", self);
      if (fn.type !== "ArrowFunctionExpression") scope.declare("arguments", "var", [...args]);
      for (let i = 0; i < fn.params.length; i++) {
        const p = fn.params[i];
        for (const n of patternNames(p)) scope.declare(n, "let", undefined, true);
        if (p.type === "RestElement") { yield* bind(p.argument, args.slice(i), scope, "let"); break; }
        yield* bind(p, args[i], scope, "let");
      }
      if (fn.expression) return yield* ev(fn.body, scope);
      const inner = new Scope(scope, ctx);
      for (const n of varNames(fn.body.body)) if (!scope.vars.has(n)) inner.declare(n, "var", undefined);
      declareBlock(fn.body.body, inner);
      const c = yield* execList(fn.body.body, inner);
      return c.k === "return" ? c.v : undefined;
    };
    if (fn.async && fn.generator) throw new SyntaxError("Async generators are not supported in the playground");
    return fn.async ? runAsync(body()) : fn.generator ? runGen(body()) : runSync(body());
  }
  function makeFunction(fn: Node, scope: Scope, name = "", home?: any): any {
    let f: any;
    if (fn.type === "ArrowFunctionExpression") f = (...args: any[]) => invoke(fn, scope, scope.ctx, args, f);
    else f = function (this: any, ...args: any[]) { return invoke(fn, scope, { thisValue: this, thisInit: true, newTarget: new.target, home, fnArgs: args }, args, f); };
    Object.defineProperty(f, "name", { value: fn.id?.name ?? name });
    const optional = fn.params.findIndex((p: Node) => p.type === "RestElement" || p.type === "AssignmentPattern");
    Object.defineProperty(f, "length", { value: optional < 0 ? fn.params.length : optional });
    if (fn.generator) Object.defineProperty(f, "prototype", { value: Object.create(Object.getPrototypeOf(function* () { /* probe */ }).prototype), writable: true });
    return f;
  }
  const named = function* (n: Node, scope: Scope, name: string): Gen {
    if ((n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression") && !n.id) return makeFunction(n, scope, name);
    if (n.type === "ClassExpression" && !n.id) return yield* makeClass(n, scope, name);
    return yield* ev(n, scope);
  };
  const keyOf = function* (n: Node, computed: boolean, scope: Scope): Gen { return computed ? toKey(yield* ev(n, scope)) : n.type === "Identifier" ? n.name : n.type === "PrivateIdentifier" ? "#" + n.name : String(n.value); };
  const toKey = (v: any) => (typeof v === "symbol" ? v : String(v));
  const fnName = (k: any, prefix = "") => (prefix ? prefix + " " : "") + (typeof k === "symbol" ? `[${k.description ?? ""}]` : String(k));

  // ----- classes -----
  type Klass = { n: Node; name: string; cscope: Scope; parent: any; ctorNode?: Node; fields: [any, Node][]; store: WeakMap<object, Map<string, any>>; C: any; proto: any; statics: (() => void)[] };
  /** A scope whose `this` is `obj`, for field initializers and static blocks. */
  const memberScope = (k: Klass, obj: any, home: any) => new Scope(k.cscope, { thisValue: obj, thisInit: true, newTarget: undefined, home, fnArgs: [] });
  const fieldValue = (k: Klass, value: Node | null, obj: any, home: any, name: string) => (value ? runSync(named(value, memberScope(k, obj, home), name)) : undefined);
  const defineField = (obj: any, key: any, v: any) => Object.defineProperty(obj, key, { value: v, enumerable: true, writable: true, configurable: true });
  function initFields(k: Klass, obj: any) {
    k.store.set(obj, k.store.get(obj) ?? new Map());
    for (const [key, f] of k.fields) {
      const v = fieldValue(k, f.value, obj, k.C.prototype, typeof key === "string" ? key.replace(/^#/, "") : "");
      if (typeof key === "string" && key[0] === "#" && f.key.type === "PrivateIdentifier") k.store.get(obj)!.set(key.slice(1), v);
      else defineField(obj, key, v);
    }
  }
  function superless(k: Klass, ctx: Ctx, args: any[], newTarget: any) {
    if (k.parent === null) throw new TypeError("Super constructor null of anonymous class is not a constructor");
    ctx.thisValue = Reflect.construct(k.parent, args, newTarget); ctx.thisInit = true; initFields(k, ctx.thisValue);
  }
  function construct(k: Klass, args: any[], newTarget: any) {
    const derived = !!k.n.superClass;
    const ctx: Ctx = { thisValue: undefined, thisInit: !derived, newTarget, home: k.C.prototype, fnArgs: args, derived: derived ? { parent: k.parent, init: (o) => initFields(k, o) } : undefined };
    if (!derived) { ctx.thisValue = Object.create(newTarget.prototype); initFields(k, ctx.thisValue); }
    if (k.ctorNode) { const r = invoke(k.ctorNode, k.cscope, ctx, args, k.C); if (r !== null && (typeof r === "object" || typeof r === "function")) return r; }
    else if (derived) superless(k, ctx, args, newTarget);
    if (!ctx.thisInit) throw new ReferenceError("Must call super constructor in derived class before accessing 'this' or returning from derived constructor");
    return ctx.thisValue;
  }
  /** The constructor function and its prototype, chained to the superclass. */
  function classObject(k: Klass) {
    const { n, name, parent, ctorNode } = k;
    const C: any = function (this: any, ...args: any[]) { if (!new.target) throw new TypeError(`Class constructor ${name} cannot be invoked without 'new'`); return construct(k, args, new.target); };
    classes.add(C);
    Object.defineProperty(C, "name", { value: name });
    Object.defineProperty(C, "length", { value: ctorNode ? ctorNode.params.length : 0 });
    const proto = Object.create(n.superClass ? (parent === null ? null : parent.prototype) : Object.prototype);
    Object.defineProperty(proto, "constructor", { value: C, writable: true, configurable: true });
    Object.defineProperty(C, "prototype", { value: proto, writable: false });
    if (n.superClass && parent !== null) Object.setPrototypeOf(C, parent);
    k.C = C; k.proto = proto;
  }
  function staticBlock(k: Klass, m: Node) {
    k.statics.push(() => { const s = memberScope(k, k.C, k.C); declareBlock(m.body, s); runSync(execList(m.body, s)); });
  }
  function fieldMember(k: Klass, m: Node, key: any) {
    if (!m.static) { k.fields.push([key, m]); return; }
    k.statics.push(() => {
      const v = fieldValue(k, m.value, k.C, k.C, String(key).replace(/^#/, ""));
      if (m.key.type === "PrivateIdentifier") k.store.get(k.C)!.set(key.slice(1), v); else defineField(k.C, key, v);
    });
  }
  function method(k: Klass, m: Node, key: any) {
    const target = m.static ? k.C : k.proto, accessor = m.kind === "get" || m.kind === "set";
    const f = makeFunction(m.value, k.cscope, fnName(key, accessor ? m.kind : ""), target);
    if (m.key.type === "PrivateIdentifier") {
      const pname = key.slice(1), privates = k.cscope.privates!;
      privates.set(pname, m.kind === "method" ? { kind: "method", value: f, store: k.store } : ({ kind: "get", ...(privates.get(pname) ?? {}), [m.kind]: f, store: k.store } as Priv));
    } else if (accessor) Object.defineProperty(target, key, { ...Object.getOwnPropertyDescriptor(target, key), [m.kind]: f, configurable: true, enumerable: false });
    else Object.defineProperty(target, key, { value: f, writable: true, configurable: true, enumerable: false });
  }
  function* member(k: Klass, m: Node): Gen<void> {
    if (m.type === "StaticBlock") return staticBlock(k, m);
    if (m.kind === "constructor") return;
    const key = yield* keyOf(m.key, m.computed, k.cscope);
    if (m.type === "PropertyDefinition") fieldMember(k, m, key); else method(k, m, key);
  }
  /** After the members: private fields are known to every method, then the class binds its own name and runs what is static. */
  function finishClass(k: Klass, members: Node[]) {
    const { n, cscope, store, C } = k;
    for (const m of members) if (m.type === "PropertyDefinition" && m.key.type === "PrivateIdentifier") cscope.privates!.set(m.key.name, { kind: "field", store });
    if (members.some((m) => m.static && m.key?.type === "PrivateIdentifier")) store.set(C, new Map());
    if (n.id) { const b = cscope.vars.get(n.id.name)!; b.value = C; b.init = true; }
    for (const s of k.statics) s();
  }
  function* superOf(n: Node, scope: Scope): Gen {
    if (!n.superClass) return undefined;
    const parent = yield* ev(n.superClass, scope);
    if (parent !== null && typeof parent !== "function") throw new TypeError(`Class extends value ${inspect(parent)} is not a constructor or null`);
    return parent;
  }
  function* makeClass(n: Node, scope: Scope, nameHint = ""): Gen {
    const cscope = new Scope(scope, scope.ctx);
    cscope.privates = new Map();
    if (n.id) cscope.declare(n.id.name, "const", undefined, false);
    const members: Node[] = n.body.body;
    const k: Klass = { n, name: n.id?.name ?? nameHint, cscope, parent: yield* superOf(n, scope), ctorNode: members.find((m) => m.kind === "constructor")?.value, fields: [], store: new WeakMap(), C: undefined, proto: undefined, statics: [] };
    classObject(k);
    for (const m of members) yield* member(k, m);
    finishClass(k, members);
    return k.C;
  }
  const privGet = (obj: any, name: string, scope: Scope) => {
    const p = scope.private_(name);
    if (!p.store.has(obj)) throw new TypeError(`Cannot read private member #${name} from an object whose class did not declare it`);
    if (p.kind === "method") return p.value;
    if (p.kind === "field") return p.store.get(obj)!.get(name);
    if (!p.get) throw new TypeError(`'#${name}' was defined without a getter`);
    return p.get.call(obj);
  };
  const privSet = (obj: any, name: string, v: any, scope: Scope) => {
    const p = scope.private_(name);
    if (!p.store.has(obj)) throw new TypeError(`Cannot write private member #${name} to an object whose class did not declare it`);
    if (p.kind === "field") p.store.get(obj)!.set(name, v);
    else if (p.set) p.set.call(obj, v);
    else throw new TypeError(`'#${name}' was defined without a setter`);
  };

  // ----- bindings -----
  function setName(name: string, v: any, scope: Scope, mode: string) {
    if (mode === "let" || mode === "const") { const b = scope.vars.get(name) ?? scope.find(name)!; b.value = v; b.init = true; return; }
    const b = scope.find(name);
    if (!b) { root.declare(name, "var", v); return; }
    if (!b.init) throw new ReferenceError(`Cannot access '${name}' before initialization`);
    if (b.kind === "const") throw new TypeError("Assignment to constant variable.");
    b.value = v;
  }
  function* bindDefault(p: Node, v: any, scope: Scope, mode: string): Gen<void> {
    yield* bind(p.left, v === undefined ? yield* named(p.right, scope, p.left.type === "Identifier" ? p.left.name : "") : v, scope, mode);
  }
  function* bindArray(p: Node, v: any, scope: Scope, mode: string): Gen<void> {
    if (v === null || v === undefined || typeof v[Symbol.iterator] !== "function") throw new TypeError(`${inspect(v)} is not iterable`);
    const it = v[Symbol.iterator]();
    let done = false;
    try {
      for (const el of p.elements) {
        if (el?.type === "RestElement") { const rest: any[] = []; for (let r = it.next(); !r.done; r = it.next()) rest.push(r.value); done = true; yield* bind(el.argument, rest, scope, mode); break; }
        const r = done ? { done: true, value: undefined } : it.next();
        if (r.done) done = true;
        if (el) yield* bind(el, r.value, scope, mode);
      }
    } finally { if (!done) it.return?.(); }
  }
  const restOf = (v: any, used: any[]) => { const rest: any = {}; for (const k of Reflect.ownKeys(Object(v))) if (!used.includes(k) && Object.getOwnPropertyDescriptor(v, k)?.enumerable) rest[k] = v[k]; return rest; };
  function* bindObject(p: Node, v: any, scope: Scope, mode: string): Gen<void> {
    if (v === null || v === undefined) throw new TypeError(`Cannot destructure '${v}' as it is ${v}.`);
    const used: any[] = [];
    for (const prop of p.properties) {
      if (prop.type === "RestElement") { yield* bind(prop.argument, restOf(v, used), scope, mode); continue; }
      const key = yield* keyOf(prop.key, prop.computed, scope);
      used.push(key);
      yield* bind(prop.value, guard(v[key]), scope, mode);
    }
  }
  const BINDERS: Record<string, (p: Node, v: any, scope: Scope, mode: string) => Gen<void>> = {
    *Identifier(p, v, scope, mode) { setName(p.name, v, scope, mode); },
    *MemberExpression(p, v, scope) { (yield* ref(p, scope)).set(v); },
    AssignmentPattern: bindDefault, ArrayPattern: bindArray, ObjectPattern: bindObject,
  };
  function* bind(p: Node, v: any, scope: Scope, mode: string): Gen<void> {
    step();
    if (!BINDERS[p.type]) throw new SyntaxError(`Cannot bind to ${p.type}`);
    yield* BINDERS[p.type](p, v, scope, mode);
  }
  function declareBlock(stmts: Node[], scope: Scope) {
    for (const s of stmts) {
      if (s.type === "VariableDeclaration" && s.kind !== "var") s.declarations.forEach((d: Node) => patternNames(d.id).forEach((n) => scope.declare(n, s.kind, undefined, false)));
      else if (s.type === "ClassDeclaration") scope.declare(s.id.name, "let", undefined, false);
      else if (s.type === "FunctionDeclaration") scope.declare(s.id.name, "var", makeFunction(s, scope));
    }
  }
  type Ref = { get: () => any; set: (v: any) => void; thisArg?: any };
  function* ref(n: Node, scope: Scope): Gen<Ref> {
    if (n.type === "Identifier") return { get: () => lookup(n.name, scope), set: (v) => setName(n.name, v, scope, "assign") };
    if (n.type !== "MemberExpression") throw new SyntaxError("Invalid assignment target");
    if (n.object.type === "Super") { const home = scope.ctx.home, key = yield* keyOf(n.property, n.computed, scope), base = Object.getPrototypeOf(home); return { get: () => Reflect.get(base, key, scope.ctx.thisValue), set: (v) => { Reflect.set(base, key, v, scope.ctx.thisValue); } }; }
    const obj = yield* ev(n.object, scope);
    if (n.optional && (obj === null || obj === undefined)) throw new Short();
    if (n.property.type === "PrivateIdentifier") return { get: () => privGet(obj, n.property.name, scope), set: (v) => privSet(obj, n.property.name, v, scope), thisArg: obj };
    const key = yield* keyOf(n.property, n.computed, scope);
    const nullish = () => { throw new TypeError(`Cannot read properties of ${obj} (reading '${String(key)}')`); };
    return { get: () => (obj === null || obj === undefined ? nullish() : guard(obj[key])), set: (v) => { if (obj === null || obj === undefined) throw new TypeError(`Cannot set properties of ${obj} (setting '${String(key)}')`); if (key === "__proto__") throw new TypeError("Setting __proto__ is blocked in the playground"); obj[key] = v; }, thisArg: obj };
  }
  function lookup(name: string, scope: Scope) {
    const b = scope.find(name);
    if (!b) throw new ReferenceError(`${name} is not defined`);
    if (!b.init) throw new ReferenceError(`Cannot access '${name}' before initialization`);
    return b.value;
  }

  // ----- statements -----
  function* execList(stmts: Node[], scope: Scope): Gen<C> {
    let last: any;
    for (const s of stmts) {
      const c = yield* exec(s, scope);
      if (c.k !== "normal") return c.v === undefined && c.k !== "return" ? { ...c, v: last } : c;
      if (c.v !== undefined) last = c.v;
    }
    return { k: "normal", v: last };
  }
  function* block(stmts: Node[], scope: Scope): Gen<C> { const s = new Scope(scope, scope.ctx); declareBlock(stmts, s); return yield* execList(stmts, s); }
  const loopDone = (c: C, labels: string[]): "break" | "continue" | "exit" | null => {
    if (c.k === "break") return !c.label || labels.includes(c.label) ? "break" : "exit";
    if (c.k === "continue") return !c.label || labels.includes(c.label) ? "continue" : "exit";
    return c.k === "return" ? "exit" : null;
  };
  /** One turn of a loop's body: its completion, what the loop does next, and the loop's value so far. */
  function* turn(body: Node, scope: Scope, labels: string[], was: any): Gen<{ c: C; d: ReturnType<typeof loopDone>; v: any }> {
    const c = yield* exec(body, scope);
    return { c, d: loopDone(c, labels), v: c.v !== undefined ? c.v : was };
  }
  function* whileLoop(s: Node, scope: Scope, labels: string[]): Gen<C> {
    let v: any;
    for (let first = true; ; first = false) {
      if (!(first && s.type === "DoWhileStatement") && !(yield* ev(s.test, scope))) break;
      const t = yield* turn(s.body, scope, labels, v);
      v = t.v;
      if (t.d === "break") break;
      if (t.d === "exit") return t.c;
    }
    return { k: "normal", v };
  }
  function* forInit(s: Node, loop: Scope): Gen<void> {
    if (s.init?.type === "VariableDeclaration") { declareBlock([s.init], loop); yield* exec(s.init, loop); }
    else if (s.init) yield* ev(s.init, loop);
  }
  function* forLoop(s: Node, scope: Scope, labels: string[]): Gen<C> {
    const loop = new Scope(scope, scope.ctx), perIter = s.init?.type === "VariableDeclaration" && s.init.kind !== "var" ? s.init.declarations.flatMap((d: Node) => patternNames(d.id)) : [];
    yield* forInit(s, loop);
    let iter = loop, v: any;
    // each turn gets its own copy of the `let` names, so a closure keeps the value of its turn
    const copy = () => { if (!perIter.length) return; const n = new Scope(scope, scope.ctx); for (const name of perIter) n.vars.set(name, { ...iter.vars.get(name)! }); iter = n; };
    copy();
    for (;;) {
      if (s.test && !(yield* ev(s.test, iter))) break;
      const t = yield* turn(s.body, iter, labels, v);
      v = t.v;
      if (t.d === "break") break;
      if (t.d === "exit") return t.c;
      copy();
      if (s.update) yield* ev(s.update, iter);
    }
    return { k: "normal", v };
  }
  /** What a for-in walks (the keys) or a for-of walks (the value's own iterator, async first for `for await`). */
  function iterate(s: Node, right: any): any {
    if (s.type === "ForInStatement") { const keys: string[] = []; for (const key in right) keys.push(key); return keys[Symbol.iterator](); }
    if (s.await) return (right?.[Symbol.asyncIterator] ?? right?.[Symbol.iterator])?.call(right);
    if (right === null || right === undefined || typeof right[Symbol.iterator] !== "function") throw new TypeError(`${text(s.right)} is not iterable`);
    return right[Symbol.iterator]();
  }
  function* bindLeft(left: Node, value: any, iter: Scope): Gen<void> {
    if (left.type !== "VariableDeclaration") { yield* bind(left, value, iter, "assign"); return; }
    if (left.kind !== "var") patternNames(left.declarations[0].id).forEach((n) => iter.declare(n, left.kind, undefined, false));
    yield* bind(left.declarations[0].id, value, iter, left.kind === "var" ? "assign" : left.kind);
  }
  function* forEachLoop(s: Node, scope: Scope, labels: string[]): Gen<C> {
    const it = iterate(s, yield* ev(s.right, scope)), isAwait = s.type === "ForOfStatement" && s.await;
    let v: any, done = false;
    try {
      for (;;) {
        let r = it.next();
        if (isAwait) r = yield { await: r };
        if (r.done) { done = true; break; }
        const value = isAwait ? yield { await: r.value } : r.value;
        const iter = new Scope(scope, scope.ctx);
        yield* bindLeft(s.left, value, iter);
        const t = yield* turn(s.body, iter, labels, v);
        v = t.v;
        if (t.d === "break") break;
        if (t.d === "exit") return t.c;
      }
    } finally { if (!done) it.return?.(); }
    return { k: "normal", v };
  }
  function* handle(h: Node, error: unknown, scope: Scope): Gen<C> {
    const cs = new Scope(scope, scope.ctx);
    if (h.param) { patternNames(h.param).forEach((n) => cs.declare(n, "let", undefined, true)); yield* bind(h.param, error, cs, "let"); }
    return yield* block(h.body.body, cs);
  }
  function* tryStatement(s: Node, scope: Scope): Gen<C> {
    let c: C = NORMAL;
    try { c = yield* block(s.block.body, scope); }
    catch (e) {
      if (e instanceof Halt || !s.handler) throw e;
      c = yield* handle(s.handler, e, scope);
    } finally {
      if (s.finalizer && !halted) { const f = yield* block(s.finalizer.body, scope); if (f.k !== "normal") return f; }
    }
    return c;
  }
  /** The first case that matches, else `default`, else none (-1). */
  function* caseOf(cases: Node[], d: unknown, scope: Scope): Gen<number> {
    for (let i = 0; i < cases.length; i++) if (cases[i].test && (yield* ev(cases[i].test, scope)) === d) return i;
    return cases.findIndex((c: Node) => !c.test);
  }
  function* switchStatement(s: Node, scope: Scope): Gen<C> {
    const d = yield* ev(s.discriminant, scope), inner = new Scope(scope, scope.ctx);
    s.cases.forEach((c: Node) => declareBlock(c.consequent, inner));
    const start = yield* caseOf(s.cases, d, inner);
    if (start < 0) return NORMAL;
    let v: any;
    for (let i = start; i < s.cases.length; i++) {
      const c = yield* execList(s.cases[i].consequent, inner);
      if (c.v !== undefined) v = c.v;
      if (c.k === "break" && !c.label) return { k: "normal", v };
      if (c.k !== "normal") return c;
    }
    return { k: "normal", v };
  }
  function* declaration(s: Node, scope: Scope): Gen<C> {
    for (const d of s.declarations) {
      if (!d.init && s.kind === "var") continue;
      const v = d.init ? yield* named(d.init, scope, d.id.type === "Identifier" ? d.id.name : "") : undefined;
      yield* bind(d.id, v, scope, s.kind === "var" ? "assign" : s.kind);
    }
    return NORMAL;
  }
  const noModules = function* (): Gen<C> { throw new SyntaxError("import/export are not available in the playground"); };
  const nothing = function* (): Gen<C> { return NORMAL; };
  const STATEMENTS: Record<string, (s: Node, scope: Scope, labels: string[]) => Gen<C>> = {
    *ExpressionStatement(s, scope) { return { k: "normal", v: yield* ev(s.expression, scope) }; },
    VariableDeclaration: declaration,
    FunctionDeclaration: nothing, EmptyStatement: nothing, DebuggerStatement: nothing,
    *ClassDeclaration(s, scope) { setName(s.id.name, yield* makeClass(s, scope), scope, "let"); return NORMAL; },
    *ReturnStatement(s, scope) { return { k: "return", v: s.argument ? yield* ev(s.argument, scope) : undefined }; },
    *BreakStatement(s) { return { k: "break", label: s.label?.name }; },
    *ContinueStatement(s) { return { k: "continue", label: s.label?.name }; },
    *ThrowStatement(s, scope) { throw yield* ev(s.argument, scope); },
    *BlockStatement(s, scope) { return yield* block(s.body, scope); },
    *IfStatement(s, scope) { const branch = (yield* ev(s.test, scope)) ? s.consequent : s.alternate; return branch ? yield* exec(branch, scope) : NORMAL; },
    *LabeledStatement(s, scope, labels) { const c = yield* exec(s.body, scope, [...labels, s.label.name]); return c.k === "break" && c.label === s.label.name ? { k: "normal", v: c.v } : c; },
    WhileStatement: whileLoop, DoWhileStatement: whileLoop, ForStatement: forLoop, ForInStatement: forEachLoop, ForOfStatement: forEachLoop,
    TryStatement: tryStatement, SwitchStatement: switchStatement,
    *WithStatement() { throw new SyntaxError("'with' is not supported in the playground"); },
    ImportDeclaration: noModules, ExportNamedDeclaration: noModules, ExportDefaultDeclaration: noModules, ExportAllDeclaration: noModules,
  };
  function exec(s: Node, scope: Scope, labels: string[] = []): Gen<C> {
    step();
    if (!STATEMENTS[s.type]) throw new SyntaxError(`Unsupported statement ${s.type}`);
    return STATEMENTS[s.type](s, scope, labels);
  }

  // ----- expressions -----
  function* args(list: Node[], scope: Scope): Gen<any[]> {
    const out: any[] = [];
    for (const a of list) if (a.type === "SpreadElement") out.push(...(yield* ev(a.argument, scope))); else out.push(yield* ev(a, scope));
    return out;
  }
  function* superCall(n: Node, scope: Scope): Gen {
    const ctx = scope.ctx;
    if (!ctx.derived) throw new SyntaxError("'super' keyword unexpected here");
    if (ctx.thisInit) throw new ReferenceError("Super constructor may only be called once");
    const a = yield* args(n.arguments, scope);
    if (ctx.derived.parent === null) throw new TypeError("Super constructor null of anonymous class is not a constructor");
    ctx.thisValue = Reflect.construct(ctx.derived.parent, a, ctx.newTarget); ctx.thisInit = true;
    ctx.derived.init(ctx.thisValue);
    return undefined;
  }
  /** The function a call or a tag names, with the `this` it is called on. */
  function* callee(c: Node, scope: Scope): Gen<{ fn: any; thisArg?: any }> {
    if (c.type !== "MemberExpression") return { fn: yield* ev(c, scope) };
    const r = yield* ref(c, scope);
    return { fn: r.get(), thisArg: c.object.type === "Super" ? scope.ctx.thisValue : r.thisArg };
  }
  function* call(n: Node, scope: Scope): Gen {
    const c = n.callee;
    if (c.type === "Super") return yield* superCall(n, scope);
    const { fn, thisArg } = yield* callee(c, scope);
    if (n.optional && (fn === null || fn === undefined)) throw new Short();
    const a = yield* args(n.arguments, scope);
    if (typeof fn !== "function") throw new TypeError(`${text(c)} is not a function`);
    return guard(Reflect.apply(fn, thisArg, a));
  }
  /** A tagged template's strings: one frozen array for each place in the source. */
  function stringsOf(n: Node): any {
    let strings = templates.get(n);
    if (!strings) { strings = Object.freeze(Object.defineProperty(n.quasi.quasis.map((q: Node) => q.value.cooked ?? undefined), "raw", { value: Object.freeze(n.quasi.quasis.map((q: Node) => q.value.raw)) })); templates.set(n, strings); }
    return strings;
  }
  function* tagged(n: Node, scope: Scope): Gen {
    const strings = stringsOf(n), values: any[] = [];
    for (const e of n.quasi.expressions) values.push(yield* ev(e, scope));
    // unlike a call, a tag on `super.x` keeps the `this` the reference itself has
    let fn: any, thisArg: any;
    if (n.tag.type === "MemberExpression") { const r = yield* ref(n.tag, scope); fn = r.get(); thisArg = r.thisArg; } else fn = yield* ev(n.tag, scope);
    if (typeof fn !== "function") throw new TypeError(`${text(n.tag)} is not a function`);
    return guard(Reflect.apply(fn, thisArg, [strings, ...values]));
  }
  function* arrayExpression(n: Node, scope: Scope): Gen {
    const out: any[] = [];
    for (const e of n.elements) { if (e === null) out.length++; else if (e.type === "SpreadElement") out.push(...(yield* ev(e.argument, scope))); else out.push(yield* ev(e, scope)); }
    return out;
  }
  const isProtoKey = (p: Node, key: unknown) => !p.computed && !p.shorthand && !p.method && key === "__proto__";
  function* property(o: any, p: Node, scope: Scope): Gen<void> {
    if (p.type === "SpreadElement") { Object.assign(o, yield* ev(p.argument, scope)); return; }
    const key = yield* keyOf(p.key, p.computed, scope);
    if (p.kind === "get" || p.kind === "set") { Object.defineProperty(o, key, { ...Object.getOwnPropertyDescriptor(o, key), [p.kind]: makeFunction(p.value, scope, fnName(key, p.kind), o), enumerable: true, configurable: true }); return; }
    if (isProtoKey(p, key)) { const proto = yield* ev(p.value, scope); if (proto === null || typeof proto === "object") Object.setPrototypeOf(o, proto); return; }
    const v = p.method ? makeFunction(p.value, scope, fnName(key), o) : yield* named(p.value, scope, typeof key === "string" ? key : "");
    defineField(o, key, v);
  }
  function* objectExpression(n: Node, scope: Scope): Gen {
    const o: any = {};
    for (const p of n.properties) yield* property(o, p, scope);
    return o;
  }
  function* deletion(target: Node, scope: Scope): Gen {
    if (target.type !== "MemberExpression") return target.type !== "Identifier";
    const obj = yield* ev(target.object, scope), key = yield* keyOf(target.property, target.computed, scope);
    return delete obj[key];
  }
  function* unary(n: Node, scope: Scope): Gen {
    if (n.operator === "typeof" && n.argument.type === "Identifier" && !scope.find(n.argument.name)) return "undefined";
    if (n.operator === "delete") return yield* deletion(n.argument, scope);
    const v = yield* ev(n.argument, scope);
    if (!UNARY[n.operator]) throw new SyntaxError(`Unsupported expression ${n.type}`);
    return UNARY[n.operator](v);
  }
  function* assign(n: Node, scope: Scope): Gen {
    if (n.left.type === "ObjectPattern" || n.left.type === "ArrayPattern") { const v = yield* ev(n.right, scope); yield* bind(n.left, v, scope, "assign"); return v; }
    const r = yield* ref(n.left, scope), v = yield* named(n.right, scope, n.left.type === "Identifier" ? n.left.name : "");
    r.set(v); return v;
  }
  function* compoundAssign(n: Node, scope: Scope): Gen {
    const r = yield* ref(n.left, scope), cur = r.get();
    if (n.operator === "&&=" || n.operator === "||=" || n.operator === "??=") {
      if (settled(n.operator, cur)) return cur;
      const v = yield* named(n.right, scope, n.left.type === "Identifier" ? n.left.name : ""); r.set(v); return v;
    }
    const v = binop(n.operator.slice(0, -1), cur, yield* ev(n.right, scope));
    r.set(v); return v;
  }
  function* yieldExpression(n: Node, scope: Scope): Gen {
    const v = n.argument ? yield* ev(n.argument, scope) : undefined;
    if (!n.delegate) return yield { yield: v };
    const it = v[Symbol.iterator]();
    let r = it.next();
    while (!r.done) { const sent = yield { yield: r.value }; r = it.next(sent); }
    return r.value;
  }
  const EXPRESSIONS: Record<string, (n: Node, scope: Scope) => Gen> = {
    *Literal(n) { return n.regex ? new RegExp(n.regex.pattern, n.regex.flags) : n.bigint !== undefined ? BigInt(n.bigint) : n.value; },
    *Identifier(n, scope) { return lookup(n.name, scope); },
    *ThisExpression(_n, scope) { if (!scope.ctx.thisInit) throw new ReferenceError("Must call super constructor in derived class before accessing 'this' or returning from derived constructor"); return scope.ctx.thisValue; },
    *TemplateLiteral(n, scope) { let s = n.quasis[0].value.cooked; for (let i = 0; i < n.expressions.length; i++) s += `${yield* ev(n.expressions[i], scope)}` + n.quasis[i + 1].value.cooked; return s; },
    TaggedTemplateExpression: tagged, ArrayExpression: arrayExpression, ObjectExpression: objectExpression,
    *FunctionExpression(n, scope) { return makeFunction(n, scope); },
    *ArrowFunctionExpression(n, scope) { return makeFunction(n, scope); },
    ClassExpression: makeClass, UnaryExpression: unary,
    *UpdateExpression(n, scope) {
      const r = yield* ref(n.argument, scope);
      let t = r.get();
      const old = n.operator === "++" ? t++ : t--;
      r.set(t);
      return n.prefix ? t : old;
    },
    *BinaryExpression(n, scope) {
      if (n.left.type === "PrivateIdentifier") { const obj = yield* ev(n.right, scope); return scope.private_(n.left.name).store.has(obj); }
      const a = yield* ev(n.left, scope), b = yield* ev(n.right, scope);
      return binop(n.operator, a, b);
    },
    *LogicalExpression(n, scope) { const a = yield* ev(n.left, scope); return settled(n.operator, a) ? a : yield* ev(n.right, scope); },
    *AssignmentExpression(n, scope) { return yield* (n.operator === "=" ? assign : compoundAssign)(n, scope); },
    *ConditionalExpression(n, scope) { return (yield* ev(n.test, scope)) ? yield* ev(n.consequent, scope) : yield* ev(n.alternate, scope); },
    *SequenceExpression(n, scope) { let v: any; for (const e of n.expressions) v = yield* ev(e, scope); return v; },
    *MemberExpression(n, scope) { return (yield* ref(n, scope)).get(); },
    *ChainExpression(n, scope) { try { return yield* ev(n.expression, scope); } catch (e) { if (e instanceof Short) return undefined; throw e; } },
    CallExpression: call,
    *NewExpression(n, scope) {
      const C = yield* ev(n.callee, scope), a = yield* args(n.arguments, scope);
      if (typeof C !== "function") throw new TypeError(`${text(n.callee)} is not a constructor`);
      return guard(Reflect.construct(C, a));
    },
    *AwaitExpression(n, scope) { return yield { await: yield* ev(n.argument, scope) }; },
    YieldExpression: yieldExpression,
    *MetaProperty(n, scope) { return n.meta.name === "new" ? scope.ctx.newTarget : undefined; },
    *ImportExpression() { return Promise.reject(new Error("import() is not available in the playground")); },
    *Super() { throw new SyntaxError("'super' keyword unexpected here"); },
  };
  function ev(n: Node, scope: Scope): Gen {
    step();
    if (!EXPRESSIONS[n.type]) throw new SyntaxError(`Unsupported expression ${n.type}`);
    return EXPRESSIONS[n.type](n, scope);
  }

  // ----- console and timers -----
  const quote = (v: string) => `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`;
  const PRIMITIVES: Record<string, (v: any, nested: boolean) => string> = {
    string: (v, nested) => (nested ? quote(v) : v),
    number: (v) => (Object.is(v, -0) ? "-0" : String(v)),
    bigint: (v) => `${v}n`,
    symbol: (v) => v.toString(),
    boolean: (v) => String(v),
    undefined: (v) => String(v),
    function: (v) => (classes.has(v) ? inspectClass(v) : `[Function: ${v.name || "(anonymous)"}]`),
  };
  const inspectClass = (v: any) => {
    const up = Object.getPrototypeOf(v);
    return `[class ${v.name || "(anonymous)"}${up !== Function.prototype && up?.name ? ` extends ${up.name}` : ""}]`;
  };
  /** Objects that print as one piece. */
  function asValue(v: any): string | undefined {
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (v instanceof Date) return isNaN(+v) ? "Invalid Date" : v.toISOString();
    if (v instanceof RegExp) return String(v);
    if (v instanceof Promise) return "Promise { <pending or settled> }";
    return undefined;
  }
  type Show = (x: unknown) => string;
  type Wrap = (open: string, items: string[], close: string, prefix?: string) => string;
  const wrapAt = (depth: number): Wrap => (open, items, close, prefix = "") => {
    if (!items.length) return `${prefix}${open}${close}`;
    const one = `${prefix}${open} ${items.join(", ")} ${close}`;
    return one.length <= 72 && !one.includes("\n") ? one : `${prefix}${open}\n${items.map((x) => "  ".repeat(depth + 1) + x).join(",\n")}\n${"  ".repeat(depth)}${close}`;
  };
  function arrayItems(v: any[], show: Show): string[] {
    const items: string[] = [];
    let holes = 0;
    const gap = () => { if (holes) items.push(`<${holes} empty item${holes > 1 ? "s" : ""}>`); holes = 0; };
    for (let i = 0; i < Math.min(v.length, 100); i++) { if (!(i in v)) { holes++; continue; } gap(); items.push(show(v[i])); }
    gap();
    if (v.length > 100) items.push(`... ${v.length - 100} more items`);
    return items;
  }
  const keyLabel = (k: string | symbol) => (typeof k === "symbol" ? `[${k.toString()}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`);
  const described = (d: PropertyDescriptor, show: Show) => (d.get || d.set ? `[${d.get && d.set ? "Getter/Setter" : d.get ? "Getter" : "Setter"}]` : show(d.value));
  function className(v: object): string {
    const proto = Object.getPrototypeOf(v);
    if (proto === null) return "[Object: null prototype] ";
    return proto !== Object.prototype && proto.constructor?.name ? proto.constructor.name + " " : "";
  }
  function ownItems(v: any, show: Show): string[] {
    return Reflect.ownKeys(v).filter((k) => Object.getOwnPropertyDescriptor(v, k)!.enumerable).map((k) => `${keyLabel(k)}: ${described(Object.getOwnPropertyDescriptor(v, k)!, show)}`);
  }
  function collection(v: any, show: Show, wrap: Wrap): string {
    if (Array.isArray(v)) return wrap("[", arrayItems(v, show), "]");
    if (v instanceof Map) return wrap("{", [...v].map(([a, b]) => `${show(a)} => ${show(b)}`), "}", `Map(${v.size}) `);
    if (v instanceof Set) return wrap("{", [...v].map(show), "}", `Set(${v.size}) `);
    if (ArrayBuffer.isView(v)) return wrap("[", Array.from(v as any, show), "]", `${v.constructor.name}(${(v as any).length}) `);
    return wrap("{", ownItems(v, show), "}", className(v));
  }
  const inspect = (v: any, depth = 0, seen: any[] = []): string => {
    if (v === null) return "null";
    const primitive = PRIMITIVES[typeof v];
    if (primitive) return primitive(v, depth > 0);
    if (seen.includes(v)) return "[Circular *1]";
    const whole = asValue(v);
    if (whole !== undefined) return whole;
    if (depth > 2) return Array.isArray(v) ? "[Array]" : "[Object]";
    const s2 = [...seen, v];
    return collection(v, (x) => inspect(x, depth + 1, s2), wrapAt(depth));
  };
  const format = (a: any[]) => {
    if (typeof a[0] === "string" && /%[sdifjoOc%]/.test(a[0])) {
      let i = 1;
      const head = a[0].replace(/%([sdifjoOc%])/g, (m: string, c: string) => {
        if (c === "%") return "%";
        if (i >= a.length) return m;
        const x = a[i++];
        return c === "s" ? (typeof x === "string" ? x : inspect(x, 1)) : c === "d" || c === "i" ? String(c === "i" ? Math.trunc(Number(x)) : Number(x)) : c === "f" ? String(Number(x)) : c === "j" ? JSON.stringify(x) : c === "c" ? "" : inspect(x, 1);
      });
      return [head, ...a.slice(i).map((x) => inspect(x))].join(" ");
    }
    return a.map((x) => inspect(x)).join(" ");
  };
  const counts = new Map<string, number>(), timersLabel = new Map<string, number>();
  let groupIndent = "";
  const log = (prefix: string) => (...a: any[]) => { output.push(...format(a).split("\n").map((l) => groupIndent + prefix + l)); };
  const consoleObj = {
    log: log(""), info: log(""), debug: log(""), warn: log("⚠ "), error: log("✖ "), trace: log("Trace: "),
    table: (data: any) => {
      const rows = Object.entries(data ?? {}), cols = [...new Set(rows.flatMap(([, r]) => (r && typeof r === "object" ? Object.keys(r) : ["Values"])))];
      const grid = [["(index)", ...cols], ...rows.map(([k, r]) => [k, ...cols.map((c) => (r && typeof r === "object" ? (c in r ? inspect((r as Record<string, unknown>)[c], 1) : "") : c === "Values" ? inspect(r, 1) : ""))])];
      const w = grid[0].map((_, j) => Math.max(...grid.map((row) => row[j].length)));
      const line = (row: string[]) => "│ " + row.map((c, j) => c.padEnd(w[j])).join(" │ ") + " │";
      output.push("┌─" + w.map((x) => "─".repeat(x)).join("─┬─") + "─┐", line(grid[0]), "├─" + w.map((x) => "─".repeat(x)).join("─┼─") + "─┤", ...grid.slice(1).map(line), "└─" + w.map((x) => "─".repeat(x)).join("─┴─") + "─┘");
    },
    assert: (c: any, ...a: any[]) => { if (!c) output.push("✖ Assertion failed" + (a.length ? ": " + format(a) : "")); },
    count: (l = "default") => { counts.set(l, (counts.get(l) ?? 0) + 1); output.push(`${l}: ${counts.get(l)}`); },
    countReset: (l = "default") => counts.delete(l),
    group: (...a: any[]) => { if (a.length) output.push(groupIndent + format(a)); groupIndent += "  "; }, groupEnd: () => { groupIndent = groupIndent.slice(2); },
    time: (l = "default") => { timersLabel.set(l, clock); }, timeEnd: (l = "default") => { output.push(`${l}: ${clock - (timersLabel.get(l) ?? clock)}ms (virtual)`); timersLabel.delete(l); },
    dir: (v: any) => output.push(inspect(v)),
  };
  let clock = 0, seq = 0;
  const timers: { id: number; at: number; seq: number; fn: any; args: any[]; every?: number }[] = [];
  const addTimer = (fn: any, ms: any, a: any[], every: boolean) => { const id = ++seq, d = Math.max(0, Number(ms) || 0); timers.push({ id, at: clock + d, seq: id, fn, args: a, every: every ? Math.max(1, d) : undefined }); return id; };
  const clear = (id: any) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); };
  const g: Record<string, any> = Object.fromEntries(SAFE_GLOBALS.filter((k) => (globalThis as any)[k] !== undefined).map((k) => [k, (globalThis as any)[k]]));
  Object.assign(g, {
    console: consoleObj, undefined: undefined,
    setTimeout: (fn: any, ms: any, ...a: any[]) => addTimer(fn, ms, a, false), setInterval: (fn: any, ms: any, ...a: any[]) => addTimer(fn, ms, a, true),
    clearTimeout: clear, clearInterval: clear, setImmediate: (fn: any, ...a: any[]) => addTimer(fn, 0, a, false),
    queueMicrotask: (fn: any) => { Promise.resolve().then(() => fn()); },
  }, opt.globals);
  g.globalThis = g;
  const topCtx: Ctx = { thisValue: undefined, thisInit: true, newTarget: undefined, home: undefined, fnArgs: [] };
  const root = new Scope(null, topCtx);
  for (const [k, v] of Object.entries(g)) root.declare(k, k === "undefined" || k === "NaN" || k === "Infinity" ? "const" : "var", v);

  // ----- run -----
  const result: RunResult = { output };
  const tick = () => new Promise<void>((r) => ((globalThis as any).setTimeout ? (globalThis as any).setTimeout(r, 0) : Promise.resolve().then(r)));
  function fire() {
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const t = timers.shift()!;
    clock = t.at;
    if (t.every) timers.push({ ...t, at: clock + t.every, seq: ++seq });
    try { if (typeof t.fn === "function") t.fn(...t.args); } catch (e) { if (e instanceof Halt) throw e; output.push(`Uncaught ${inspect(e)}`); }
  }
  /** The virtual event loop: until the program is done and no timer is left, at most 10,000 turns. */
  async function drain(done: () => boolean, failed: () => unknown) {
    for (let n = 0, idle = 0; n < 10000; n++) {
      await tick();
      if (halted) throw halted;
      if (failed() !== undefined) throw failed();
      if (timers.length) { idle = 0; fire(); }
      else if (done() || (!opt.busy?.() && ++idle > 50)) return;
    }
  }
  try {
    const program = parse(code, "module");
    const scope = new Scope(root, topCtx);
    for (const n of varNames(program.body)) scope.declare(n, "var", undefined);
    declareBlock(program.body, scope);
    let done = false, failed: unknown;
    runAsync(execList(program.body, scope)).then((c: any) => { done = true; if (c.v !== undefined) result.value = typeof c.v === "string" ? inspect(c.v, 1) : inspect(c.v); }, (e) => { done = true; failed = e ?? new Error("rejected"); });
    await drain(() => done, () => failed);
    if (!done) output.push("(the program is still waiting on a promise that never settled)");
    if (timers.length) output.push("(stopped: timers were still pending after 10,000 runs)");
  } catch (e) {
    result.error = e;
    output.push(e instanceof Halt ? e.message : `Uncaught ${inspect(e)}`);
  }
  if (result.error) delete result.value;
  return result;
}
