 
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
function varNames(stmts: Node[], out: string[] = []): string[] {
  for (const s of stmts) {
    if (!s) continue;
    switch (s.type) {
      case "VariableDeclaration": if (s.kind === "var") s.declarations.forEach((d: Node) => out.push(...patternNames(d.id))); break;
      case "IfStatement": varNames([s.consequent, s.alternate], out); break;
      case "ForStatement": varNames([s.init, s.body], out); break;
      case "ForInStatement": case "ForOfStatement": varNames([s.left, s.body], out); break;
      case "WhileStatement": case "DoWhileStatement": case "LabeledStatement": varNames([s.body], out); break;
      case "BlockStatement": varNames(s.body, out); break;
      case "TryStatement": varNames([s.block, s.handler?.body, s.finalizer], out); break;
      case "SwitchStatement": s.cases.forEach((c: Node) => varNames(c.consequent, out)); break;
    }
  }
  return out;
}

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
  const runAsync = (g: Gen) => new Promise((res, rej) => {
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
  function* makeClass(n: Node, scope: Scope, nameHint = ""): Gen {
    const name = n.id?.name ?? nameHint;
    const cscope = new Scope(scope, scope.ctx);
    cscope.privates = new Map();
    if (n.id) cscope.declare(n.id.name, "const", undefined, false);
    const parent = n.superClass ? yield* ev(n.superClass, scope) : undefined;
    if (n.superClass && parent !== null && typeof parent !== "function") throw new TypeError(`Class extends value ${inspect(parent)} is not a constructor or null`);
    const members: Node[] = n.body.body, ctorNode = members.find((m) => m.kind === "constructor")?.value;
    const instanceFields: [any, Node][] = [];
    const store = new WeakMap<object, Map<string, any>>();
    const initFields = (obj: any) => {
      store.set(obj, store.get(obj) ?? new Map());
      for (const [key, f] of instanceFields) {
        const ctx: Ctx = { thisValue: obj, thisInit: true, newTarget: undefined, home: C.prototype, fnArgs: [] };
        const v = f.value ? runSync(named(f.value, new Scope(cscope, ctx), typeof key === "string" ? key.replace(/^#/, "") : "")) : undefined;
        if (typeof key === "string" && key[0] === "#" && f.key.type === "PrivateIdentifier") store.get(obj)!.set(key.slice(1), v);
        else Object.defineProperty(obj, key, { value: v, enumerable: true, writable: true, configurable: true });
      }
    };
    const construct = (args: any[], newTarget: any) => {
      const derived = !!n.superClass;
      const ctx: Ctx = { thisValue: undefined, thisInit: !derived, newTarget, home: C.prototype, fnArgs: args, derived: derived ? { parent, init: initFields } : undefined };
      if (!derived) { ctx.thisValue = Object.create(newTarget.prototype); initFields(ctx.thisValue); }
      if (ctorNode) { const r = invoke(ctorNode, cscope, ctx, args, C); if (r !== null && (typeof r === "object" || typeof r === "function")) return r; }
      else if (derived) { if (parent === null) throw new TypeError("Super constructor null of anonymous class is not a constructor"); ctx.thisValue = Reflect.construct(parent, args, newTarget); ctx.thisInit = true; initFields(ctx.thisValue); }
      if (!ctx.thisInit) throw new ReferenceError("Must call super constructor in derived class before accessing 'this' or returning from derived constructor");
      return ctx.thisValue;
    };
    const C: any = function (this: any, ...args: any[]) { if (!new.target) throw new TypeError(`Class constructor ${name} cannot be invoked without 'new'`); return construct(args, new.target); };
    classes.add(C);
    Object.defineProperty(C, "name", { value: name });
    Object.defineProperty(C, "length", { value: ctorNode ? ctorNode.params.length : 0 });
    const proto = Object.create(n.superClass ? (parent === null ? null : parent.prototype) : Object.prototype);
    Object.defineProperty(proto, "constructor", { value: C, writable: true, configurable: true });
    Object.defineProperty(C, "prototype", { value: proto, writable: false });
    if (n.superClass && parent !== null) Object.setPrototypeOf(C, parent);
    const statics: (() => void)[] = [];
    for (const m of members) {
      if (m.type === "StaticBlock") { statics.push(() => { const ctx: Ctx = { thisValue: C, thisInit: true, newTarget: undefined, home: C, fnArgs: [] }; const s = new Scope(cscope, ctx); declareBlock(m.body, s); runSync(execList(m.body, s)); }); continue; }
      if (m.kind === "constructor") continue;
      const isPriv = m.key.type === "PrivateIdentifier", key = yield* keyOf(m.key, m.computed, cscope), target = m.static ? C : proto;
      if (m.type === "PropertyDefinition") {
        if (m.static) statics.push(() => {
          const ctx: Ctx = { thisValue: C, thisInit: true, newTarget: undefined, home: C, fnArgs: [] };
          const v = m.value ? runSync(named(m.value, new Scope(cscope, ctx), String(key).replace(/^#/, ""))) : undefined;
          if (isPriv) store.get(C)!.set(key.slice(1), v); else Object.defineProperty(C, key, { value: v, enumerable: true, writable: true, configurable: true });
        });
        else instanceFields.push([key, m]);
        continue;
      }
      const f = makeFunction(m.value, cscope, fnName(key, m.kind === "get" || m.kind === "set" ? m.kind : ""), target);
      if (isPriv) {
        const pname = key.slice(1), prev = cscope.privates.get(pname);
        cscope.privates.set(pname, m.kind === "method" ? { kind: "method", value: f, store } : ({ kind: "get", ...(prev ?? {}), [m.kind]: f, store } as Priv));
        continue;
      }
      if (m.kind === "get" || m.kind === "set") Object.defineProperty(target, key, { ...Object.getOwnPropertyDescriptor(target, key), [m.kind]: f, configurable: true, enumerable: false });
      else Object.defineProperty(target, key, { value: f, writable: true, configurable: true, enumerable: false });
    }
    for (const m of members) if (m.type === "PropertyDefinition" && m.key.type === "PrivateIdentifier") cscope.privates.set(m.key.name, { kind: "field", store });
    if (members.some((m) => m.static && m.key?.type === "PrivateIdentifier")) store.set(C, new Map());
    if (n.id) { const b = cscope.vars.get(n.id.name)!; b.value = C; b.init = true; }
    for (const s of statics) s();
    return C;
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
  function* bind(p: Node, v: any, scope: Scope, mode: string): Gen<void> {
    step();
    switch (p.type) {
      case "Identifier": setName(p.name, v, scope, mode); return;
      case "MemberExpression": { const r = yield* ref(p, scope); r.set(v); return; }
      case "AssignmentPattern": yield* bind(p.left, v === undefined ? yield* named(p.right, scope, p.left.type === "Identifier" ? p.left.name : "") : v, scope, mode); return;
      case "ArrayPattern": {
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
        return;
      }
      case "ObjectPattern": {
        if (v === null || v === undefined) throw new TypeError(`Cannot destructure '${v}' as it is ${v}.`);
        const used: any[] = [];
        for (const prop of p.properties) {
          if (prop.type === "RestElement") { const rest: any = {}; for (const k of Reflect.ownKeys(Object(v))) if (!used.includes(k) && Object.getOwnPropertyDescriptor(v, k)?.enumerable) rest[k] = v[k]; yield* bind(prop.argument, rest, scope, mode); continue; }
          const key = yield* keyOf(prop.key, prop.computed, scope);
          used.push(key);
          yield* bind(prop.value, guard(v[key]), scope, mode);
        }
        return;
      }
    }
    throw new SyntaxError(`Cannot bind to ${p.type}`);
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
  function* exec(s: Node, scope: Scope, labels: string[] = []): Gen<C> {
    step();
    switch (s.type) {
      case "ExpressionStatement": return { k: "normal", v: yield* ev(s.expression, scope) };
      case "VariableDeclaration":
        for (const d of s.declarations) {
          if (!d.init && s.kind === "var") continue;
          const v = d.init ? yield* named(d.init, scope, d.id.type === "Identifier" ? d.id.name : "") : undefined;
          yield* bind(d.id, v, scope, s.kind === "var" ? "assign" : s.kind);
        }
        return NORMAL;
      case "FunctionDeclaration": case "EmptyStatement": case "DebuggerStatement": return NORMAL;
      case "ClassDeclaration": { const C = yield* makeClass(s, scope); setName(s.id.name, C, scope, "let"); return NORMAL; }
      case "ReturnStatement": return { k: "return", v: s.argument ? yield* ev(s.argument, scope) : undefined };
      case "BreakStatement": return { k: "break", label: s.label?.name };
      case "ContinueStatement": return { k: "continue", label: s.label?.name };
      case "ThrowStatement": throw yield* ev(s.argument, scope);
      case "BlockStatement": return yield* block(s.body, scope);
      case "IfStatement": return (yield* ev(s.test, scope)) ? yield* exec(s.consequent, scope) : s.alternate ? yield* exec(s.alternate, scope) : NORMAL;
      case "LabeledStatement": { const c = yield* exec(s.body, scope, [...labels, s.label.name]); return c.k === "break" && c.label === s.label.name ? NORMAL : c; }
      case "WhileStatement": case "DoWhileStatement": {
        let v: any;
        for (let first = true; ; first = false) {
          if (!(first && s.type === "DoWhileStatement") && !(yield* ev(s.test, scope))) break;
          const c = yield* exec(s.body, scope), d = loopDone(c, labels);
          if (c.v !== undefined) v = c.v;
          if (d === "break") break;
          if (d === "exit") return c;
        }
        return { k: "normal", v };
      }
      case "ForStatement": {
        const loop = new Scope(scope, scope.ctx), perIter = s.init?.type === "VariableDeclaration" && s.init.kind !== "var" ? s.init.declarations.flatMap((d: Node) => patternNames(d.id)) : [];
        if (s.init?.type === "VariableDeclaration") { declareBlock([s.init], loop); yield* exec(s.init, loop); } else if (s.init) yield* ev(s.init, loop);
        let iter = loop, v: any;
        const copy = () => { const n = new Scope(scope, scope.ctx); for (const name of perIter) n.vars.set(name, { ...iter.vars.get(name)! }); return n; };
        if (perIter.length) iter = copy();
        for (;;) {
          if (s.test && !(yield* ev(s.test, iter))) break;
          const c = yield* exec(s.body, iter), d = loopDone(c, labels);
          if (c.v !== undefined) v = c.v;
          if (d === "break") break;
          if (d === "exit") return c;
          if (perIter.length) iter = copy();
          if (s.update) yield* ev(s.update, iter);
        }
        return { k: "normal", v };
      }
      case "ForInStatement": case "ForOfStatement": {
        const right = yield* ev(s.right, scope);
        let it: any;
        if (s.type === "ForInStatement") { const keys: string[] = []; for (const key in right) keys.push(key); it = keys[Symbol.iterator](); }
        else if (s.await) it = (right?.[Symbol.asyncIterator] ?? right?.[Symbol.iterator])?.call(right);
        else { if (right === null || right === undefined || typeof right[Symbol.iterator] !== "function") throw new TypeError(`${text(s.right)} is not iterable`); it = right[Symbol.iterator](); }
        let v: any, done = false;
        try {
          for (;;) {
            let r = it.next();
            if (s.type === "ForOfStatement" && s.await) r = yield { await: r };
            if (r.done) { done = true; break; }
            const value = s.type === "ForOfStatement" && s.await ? yield { await: r.value } : r.value;
            const iter = new Scope(scope, scope.ctx);
            if (s.left.type === "VariableDeclaration") {
              if (s.left.kind !== "var") patternNames(s.left.declarations[0].id).forEach((n) => iter.declare(n, s.left.kind, undefined, false));
              yield* bind(s.left.declarations[0].id, value, iter, s.left.kind === "var" ? "assign" : s.left.kind);
            } else yield* bind(s.left, value, iter, "assign");
            const c = yield* exec(s.body, iter), d = loopDone(c, labels);
            if (c.v !== undefined) v = c.v;
            if (d === "break") break;
            if (d === "exit") return c;
          }
        } finally { if (!done) it.return?.(); }
        return { k: "normal", v };
      }
      case "TryStatement": {
        let c: C = NORMAL;
        try { c = yield* block(s.block.body, scope); }
        catch (e) {
          if (e instanceof Halt || !s.handler) throw e;
          const cs = new Scope(scope, scope.ctx);
          if (s.handler.param) { patternNames(s.handler.param).forEach((n) => cs.declare(n, "let", undefined, true)); yield* bind(s.handler.param, e, cs, "let"); }
          c = yield* block(s.handler.body.body, cs);
        } finally {
          if (s.finalizer && !halted) { const f = yield* block(s.finalizer.body, scope); if (f.k !== "normal") return f; }
        }
        return c;
      }
      case "SwitchStatement": {
        const d = yield* ev(s.discriminant, scope), inner = new Scope(scope, scope.ctx);
        s.cases.forEach((c: Node) => declareBlock(c.consequent, inner));
        let start = -1;
        for (let i = 0; i < s.cases.length && start < 0; i++) if (s.cases[i].test && (yield* ev(s.cases[i].test, inner)) === d) start = i;
        if (start < 0) start = s.cases.findIndex((c: Node) => !c.test);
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
      case "WithStatement": throw new SyntaxError("'with' is not supported in the playground");
      case "ImportDeclaration": case "ExportNamedDeclaration": case "ExportDefaultDeclaration": case "ExportAllDeclaration": throw new SyntaxError("import/export are not available in the playground");
    }
    throw new SyntaxError(`Unsupported statement ${s.type}`);
  }

  // ----- expressions -----
  function* args(list: Node[], scope: Scope): Gen<any[]> {
    const out: any[] = [];
    for (const a of list) if (a.type === "SpreadElement") out.push(...(yield* ev(a.argument, scope))); else out.push(yield* ev(a, scope));
    return out;
  }
  const binop = (op: string, a: any, b: any): any => {
    switch (op) {
      case "+": return a + b; case "-": return a - b; case "*": return a * b; case "/": return a / b; case "%": return a % b; case "**": return a ** b;
      case "==": return a == b; case "!=": return a != b; case "===": return a === b; case "!==": return a !== b; // eslint-disable-line eqeqeq
      case "<": return a < b; case ">": return a > b; case "<=": return a <= b; case ">=": return a >= b;
      case "<<": return a << b; case ">>": return a >> b; case ">>>": return a >>> b; case "&": return a & b; case "|": return a | b; case "^": return a ^ b;
      case "in": if (b === null || typeof b !== "object" && typeof b !== "function") throw new TypeError(`Cannot use 'in' operator to search for '${String(a)}' in ${b}`); return a in b;
      case "instanceof": if (typeof b !== "function") throw new TypeError("Right-hand side of 'instanceof' is not callable"); return a instanceof b;
    }
    throw new SyntaxError(`Unknown operator ${op}`);
  };
  function* call(n: Node, scope: Scope): Gen {
    const c = n.callee;
    if (c.type === "Super") {
      const ctx = scope.ctx;
      if (!ctx.derived) throw new SyntaxError("'super' keyword unexpected here");
      if (ctx.thisInit) throw new ReferenceError("Super constructor may only be called once");
      const a = yield* args(n.arguments, scope);
      if (ctx.derived.parent === null) throw new TypeError("Super constructor null of anonymous class is not a constructor");
      ctx.thisValue = Reflect.construct(ctx.derived.parent, a, ctx.newTarget); ctx.thisInit = true;
      ctx.derived.init(ctx.thisValue);
      return undefined;
    }
    let fn: any, thisArg: any;
    if (c.type === "MemberExpression") {
      const r = yield* ref(c, scope);
      fn = r.get(); thisArg = c.object.type === "Super" ? scope.ctx.thisValue : r.thisArg;
    } else fn = yield* ev(c, scope);
    if (n.optional && (fn === null || fn === undefined)) throw new Short();
    const a = yield* args(n.arguments, scope);
    if (typeof fn !== "function") throw new TypeError(`${text(c)} is not a function`);
    return guard(Reflect.apply(fn, thisArg, a));
  }
  function* ev(n: Node, scope: Scope): Gen {
    step();
    switch (n.type) {
      case "Literal": return n.regex ? new RegExp(n.regex.pattern, n.regex.flags) : n.bigint !== undefined ? BigInt(n.bigint) : n.value;
      case "Identifier": return lookup(n.name, scope);
      case "ThisExpression": if (!scope.ctx.thisInit) throw new ReferenceError("Must call super constructor in derived class before accessing 'this' or returning from derived constructor"); return scope.ctx.thisValue;
      case "TemplateLiteral": { let s = n.quasis[0].value.cooked; for (let i = 0; i < n.expressions.length; i++) s += `${yield* ev(n.expressions[i], scope)}` + n.quasis[i + 1].value.cooked; return s; }
      case "TaggedTemplateExpression": {
        let strings = templates.get(n);
        if (!strings) { strings = Object.freeze(Object.defineProperty(n.quasi.quasis.map((q: Node) => q.value.cooked ?? undefined), "raw", { value: Object.freeze(n.quasi.quasis.map((q: Node) => q.value.raw)) })); templates.set(n, strings); }
        const values: any[] = [];
        for (const e of n.quasi.expressions) values.push(yield* ev(e, scope));
        let fn: any, thisArg: any;
        if (n.tag.type === "MemberExpression") { const r = yield* ref(n.tag, scope); fn = r.get(); thisArg = r.thisArg; } else fn = yield* ev(n.tag, scope);
        if (typeof fn !== "function") throw new TypeError(`${text(n.tag)} is not a function`);
        return guard(Reflect.apply(fn, thisArg, [strings, ...values]));
      }
      case "ArrayExpression": {
        const out: any[] = [];
        for (const e of n.elements) { if (e === null) out.length++; else if (e.type === "SpreadElement") out.push(...(yield* ev(e.argument, scope))); else out.push(yield* ev(e, scope)); }
        return out;
      }
      case "ObjectExpression": {
        const o: any = {};
        for (const p of n.properties) {
          if (p.type === "SpreadElement") { Object.assign(o, yield* ev(p.argument, scope)); continue; }
          const key = yield* keyOf(p.key, p.computed, scope);
          if (p.kind === "get" || p.kind === "set") { Object.defineProperty(o, key, { ...Object.getOwnPropertyDescriptor(o, key), [p.kind]: makeFunction(p.value, scope, fnName(key, p.kind), o), enumerable: true, configurable: true }); continue; }
          if (!p.computed && !p.shorthand && !p.method && key === "__proto__") { const proto = yield* ev(p.value, scope); if (proto === null || typeof proto === "object") Object.setPrototypeOf(o, proto); continue; }
          const v = p.method ? makeFunction(p.value, scope, fnName(key), o) : yield* named(p.value, scope, typeof key === "string" ? key : "");
          Object.defineProperty(o, key, { value: v, enumerable: true, writable: true, configurable: true });
        }
        return o;
      }
      case "FunctionExpression": case "ArrowFunctionExpression": return makeFunction(n, scope);
      case "ClassExpression": return yield* makeClass(n, scope);
      case "UnaryExpression": {
        if (n.operator === "typeof" && n.argument.type === "Identifier" && !scope.find(n.argument.name)) return "undefined";
        if (n.operator === "delete") {
          if (n.argument.type !== "MemberExpression") return n.argument.type !== "Identifier";
          const obj = yield* ev(n.argument.object, scope), key = yield* keyOf(n.argument.property, n.argument.computed, scope);
          return delete obj[key];
        }
        const v = yield* ev(n.argument, scope);
        switch (n.operator) { case "!": return !v; case "-": return -v; case "+": return +v; case "~": return ~v; case "typeof": return typeof v; case "void": return undefined; }
        break;
      }
      case "UpdateExpression": {
        const r = yield* ref(n.argument, scope);
        let t = r.get();
        const old = n.operator === "++" ? t++ : t--;
        r.set(t);
        return n.prefix ? t : old;
      }
      case "BinaryExpression": {
        if (n.left.type === "PrivateIdentifier") { const obj = yield* ev(n.right, scope); return scope.private_(n.left.name).store.has(obj); }
        const a = yield* ev(n.left, scope), b = yield* ev(n.right, scope);
        return binop(n.operator, a, b);
      }
      case "LogicalExpression": {
        const a = yield* ev(n.left, scope);
        if (n.operator === "&&" ? !a : n.operator === "||" ? a : a !== null && a !== undefined) return a;
        return yield* ev(n.right, scope);
      }
      case "AssignmentExpression": {
        if (n.operator === "=") {
          if (n.left.type === "ObjectPattern" || n.left.type === "ArrayPattern") { const v = yield* ev(n.right, scope); yield* bind(n.left, v, scope, "assign"); return v; }
          const r = yield* ref(n.left, scope), v = yield* named(n.right, scope, n.left.type === "Identifier" ? n.left.name : "");
          r.set(v); return v;
        }
        const r = yield* ref(n.left, scope), cur = r.get();
        if (n.operator === "&&=" || n.operator === "||=" || n.operator === "??=") {
          if (n.operator === "&&=" ? !cur : n.operator === "||=" ? cur : cur !== null && cur !== undefined) return cur;
          const v = yield* named(n.right, scope, n.left.type === "Identifier" ? n.left.name : ""); r.set(v); return v;
        }
        const v = binop(n.operator.slice(0, -1), cur, yield* ev(n.right, scope));
        r.set(v); return v;
      }
      case "ConditionalExpression": return (yield* ev(n.test, scope)) ? yield* ev(n.consequent, scope) : yield* ev(n.alternate, scope);
      case "SequenceExpression": { let v: any; for (const e of n.expressions) v = yield* ev(e, scope); return v; }
      case "MemberExpression": return (yield* ref(n, scope)).get();
      case "ChainExpression": try { return yield* ev(n.expression, scope); } catch (e) { if (e instanceof Short) return undefined; throw e; }
      case "CallExpression": return yield* call(n, scope);
      case "NewExpression": {
        const C = yield* ev(n.callee, scope), a = yield* args(n.arguments, scope);
        if (typeof C !== "function") throw new TypeError(`${text(n.callee)} is not a constructor`);
        return guard(Reflect.construct(C, a));
      }
      case "AwaitExpression": return yield { await: yield* ev(n.argument, scope) };
      case "YieldExpression": {
        const v = n.argument ? yield* ev(n.argument, scope) : undefined;
        if (!n.delegate) return yield { yield: v };
        const it = v[Symbol.iterator]();
        let r = it.next();
        while (!r.done) { const sent = yield { yield: r.value }; r = it.next(sent); }
        return r.value;
      }
      case "MetaProperty": return n.meta.name === "new" ? scope.ctx.newTarget : undefined;
      case "ImportExpression": return Promise.reject(new Error("import() is not available in the playground"));
      case "Super": throw new SyntaxError("'super' keyword unexpected here");
    }
    throw new SyntaxError(`Unsupported expression ${n.type}`);
  }

  // ----- console and timers -----
  const inspect = (v: any, depth = 0, seen: any[] = []): string => {
    const nested = depth > 0;
    if (typeof v === "string") return nested ? `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'` : v;
    if (typeof v === "number") return Object.is(v, -0) ? "-0" : String(v);
    if (typeof v === "bigint") return `${v}n`;
    if (typeof v === "symbol") return v.toString();
    if (v === null || v === undefined || typeof v === "boolean") return String(v);
    if (typeof v === "function") return classes.has(v) ? `[class ${v.name || "(anonymous)"}${Object.getPrototypeOf(v) !== Function.prototype && Object.getPrototypeOf(v)?.name ? ` extends ${Object.getPrototypeOf(v).name}` : ""}]` : `[Function: ${v.name || "(anonymous)"}]`;
    if (seen.includes(v)) return "[Circular *1]";
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (v instanceof Date) return isNaN(+v) ? "Invalid Date" : v.toISOString();
    if (v instanceof RegExp) return String(v);
    if (v instanceof Promise) return "Promise { <pending or settled> }";
    if (depth > 2) return Array.isArray(v) ? "[Array]" : "[Object]";
    const s2 = [...seen, v];
    const wrap = (open: string, items: string[], close: string, prefix = "") => {
      if (!items.length) return `${prefix}${open}${close}`;
      const one = `${prefix}${open} ${items.join(", ")} ${close}`;
      return one.length <= 72 && !one.includes("\n") ? one : `${prefix}${open}\n${items.map((x) => "  ".repeat(depth + 1) + x).join(",\n")}\n${"  ".repeat(depth)}${close}`;
    };
    if (Array.isArray(v)) {
      const items: string[] = [];
      let holes = 0;
      for (let i = 0; i < Math.min(v.length, 100); i++) { if (!(i in v)) { holes++; continue; } if (holes) { items.push(`<${holes} empty item${holes > 1 ? "s" : ""}>`); holes = 0; } items.push(inspect(v[i], depth + 1, s2)); }
      if (holes) items.push(`<${holes} empty item${holes > 1 ? "s" : ""}>`);
      if (v.length > 100) items.push(`... ${v.length - 100} more items`);
      return wrap("[", items, "]");
    }
    if (v instanceof Map) return wrap("{", [...v].map(([a, b]) => `${inspect(a, depth + 1, s2)} => ${inspect(b, depth + 1, s2)}`), "}", `Map(${v.size}) `);
    if (v instanceof Set) return wrap("{", [...v].map((a) => inspect(a, depth + 1, s2)), "}", `Set(${v.size}) `);
    if (ArrayBuffer.isView(v)) return wrap("[", Array.from(v as any, (x: any) => inspect(x, depth + 1, s2)), "]", `${v.constructor.name}(${(v as any).length}) `);
    const proto = Object.getPrototypeOf(v), cname = proto === null ? "[Object: null prototype] " : proto !== Object.prototype && proto.constructor?.name ? proto.constructor.name + " " : "";
    const items = Reflect.ownKeys(v).filter((k) => Object.getOwnPropertyDescriptor(v, k)!.enumerable).map((k) => {
      const d = Object.getOwnPropertyDescriptor(v, k)!, key = typeof k === "symbol" ? `[${k.toString()}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`;
      return `${key}: ${d.get || d.set ? `[${d.get && d.set ? "Getter/Setter" : d.get ? "Getter" : "Setter"}]` : inspect(d.value, depth + 1, s2)}`;
    });
    return wrap("{", items, "}", cname);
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
  try {
    const program = parse(code, "module");
    const scope = new Scope(root, topCtx);
    for (const n of varNames(program.body)) scope.declare(n, "var", undefined);
    declareBlock(program.body, scope);
    let done = false, failed: unknown, idle = 0;
    runAsync(execList(program.body, scope)).then((c: any) => { done = true; if (c.v !== undefined) result.value = typeof c.v === "string" ? inspect(c.v, 1) : inspect(c.v); }, (e) => { done = true; failed = e ?? new Error("rejected"); });
    for (let n = 0; n < 10000; n++) {
      await tick();
      if (halted) throw halted;
      if (failed !== undefined) throw failed;
      if (!timers.length) { if (done || (!opt.busy?.() && ++idle > 50)) break; continue; }
      idle = 0;
      timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const t = timers.shift()!;
      clock = t.at;
      if (t.every) timers.push({ ...t, at: clock + t.every, seq: ++seq });
      try { if (typeof t.fn === "function") t.fn(...t.args); } catch (e) { if (e instanceof Halt) throw e; output.push(`Uncaught ${inspect(e)}`); }
    }
    if (!done) output.push("(the program is still waiting on a promise that never settled)");
    if (timers.length) output.push("(stopped: timers were still pending after 10,000 runs)");
  } catch (e) {
    result.error = e;
    output.push(e instanceof Halt ? e.message : `Uncaught ${inspect(e)}`);
  }
  if (result.error) delete result.value;
  return result;
}
