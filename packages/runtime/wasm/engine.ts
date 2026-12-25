// quickjs-emscripten engine: one runtime + one context per sandbox, nothing in the realm but the injected `host` object.
import { newQuickJSWASMModule, newVariant, RELEASE_SYNC, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten";
import { DEFAULT_LIMITS, SandboxError, type Json, type Sandbox, type SandboxLimits } from "./types";

/** Node finds the engine's wasm file itself. The web build ships it as an asset, as packages/native/zxing.web.ts does (the content policy allows 'wasm-unsafe-eval'). */
const wasmAt = (): { wasmLocation?: string } => (typeof process !== "undefined" && process.versions?.node ? {} : { wasmLocation: require("expo-asset").Asset.fromModule(require("@jitl/quickjs-wasmfile-release-sync/wasm")).uri }); // required lazily: Node never loads them

type Dispatch = (name: string, args: Json[]) => Promise<Json>;

export async function createEngine(names: string[], dispatch: Dispatch, limits: SandboxLimits = {}): Promise<Sandbox> {
  const L = { ...DEFAULT_LIMITS, ...limits };
  // QuickJS's own memory limit misses some allocations in the wasm build (no malloc_usable_size), so each sandbox also gets
  // its own bounded WebAssembly.Memory: past it, malloc fails and the script gets an out-of-memory error. The wasm binary is compiled once by the engine.
  const pages = (n: number) => Math.ceil(n / 65536);
  const wasmMemory = new WebAssembly.Memory({ initial: 256, maximum: Math.max(256, pages(L.memoryBytes + (16 << 20))) });
  const QuickJS = await newQuickJSWASMModule(newVariant(RELEASE_SYNC, { wasmMemory, ...wasmAt() } as never));
  const rt: QuickJSRuntime = QuickJS.newRuntime();
  rt.setMemoryLimit(L.memoryBytes);
  rt.setMaxStackSize(L.stackBytes);
  let deadline = Infinity;
  let timedOut = false;
  rt.setInterruptHandler(() => { if (Date.now() > deadline) { timedOut = true; return true; } return false; });
  const vm: QuickJSContext = rt.newContext();
  let dead = false;

  const slice = <T>(f: () => T): T => { const was = deadline; deadline = Math.min(was, Date.now() + L.timeoutMs); try { return f(); } finally { deadline = was; } }; // every touch of the realm runs inside one: reading a value can run its code
  const pump = () => { // run promise jobs (after eval and after each host call settles)
    if (dead) return;
    const r = slice(() => rt.executePendingJobs());
    if (r.error) { r.error.dispose(); }
  };
  const json = vm.getProp(vm.global, "JSON"), parse = vm.getProp(json, "parse"); // taken before the code runs, so it can't swap them
  const fromJson = (v: Json): QuickJSHandle => { // JSON -> a value in the realm (host data is data, never code)
    if (v === null || v === undefined) return vm.null;
    const s = vm.newString(JSON.stringify(v));
    try { return vm.unwrapResult(vm.callFunction(parse, json, s)); } finally { s.dispose(); }
  };

  // The `host` object: only granted functions exist on it. Each returns a Promise settled from the host side.
  const hostObj = vm.newObject();
  for (const name of names) {
    const fn = vm.newFunction(name, (...hs) => {
      const args = hs.map((h) => vm.dump(h) as Json);
      const d = vm.newPromise();
      dispatch(name, args).then(
        (v) => { if (!dead) slice(() => { const h = fromJson(v); d.resolve(h); h.dispose(); }); },
        (e) => { if (!dead) slice(() => { const h = vm.newError(String((e as Error)?.message ?? e)); d.reject(h); h.dispose(); }); },
      ).then(pump, () => undefined); // cut off by the limit: the call that waits for it ends at its wall time
      return d.handle;
    });
    vm.setProp(hostObj, name, fn);
    fn.dispose();
  }
  vm.setProp(vm.global, "host", hostObj);
  hostObj.dispose();

  const fail = (e: unknown): SandboxError => {
    if (e instanceof SandboxError) return e;
    const x = e as { message?: string; name?: string };
    const msg = String(x?.message ?? e);
    if (timedOut) { timedOut = false; return new SandboxError("timeout", "interrupted: CPU limit"); }
    if (/out of memory|memory/i.test(msg)) return new SandboxError("memory", msg);
    if (/interrupted/i.test(msg)) return new SandboxError("timeout", msg);
    return new SandboxError("script", msg);
  };

  const settle = async (h: QuickJSHandle): Promise<Json> => {
    try {
      if (vm.getPromiseState(h).type === "fulfilled" && (vm.getPromiseState(h) as { notAPromise?: boolean }).notAPromise) return slice(() => vm.dump(h) as Json);
      const p = slice(() => vm.resolvePromise(h));
      pump();
      const r = await p;
      if (r.error) { const e = slice(() => vm.dump(r.error)); r.error.dispose(); throw fail(new Error(typeof e === "object" && e ? String((e as { message?: string }).message ?? JSON.stringify(e)) : String(e))); } // fail() keeps a CPU-limit interrupt a timeout, not a script error
      const v = slice(() => vm.dump(r.value) as Json); r.value.dispose();
      return v;
    } finally { h.dispose(); }
  };

  const run = async (f: () => QuickJSHandle): Promise<Json> => {
    if (dead) throw new SandboxError("disposed", "sandbox disposed");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wall = new Promise<never>((_, rej) => { timer = setTimeout(() => { sb.dispose(); rej(new SandboxError("timeout", "wall-clock limit")); }, L.wallMs); });
    try {
      return await Promise.race([(async () => {
        const h = slice(f); // throws on a script error or limit hit
        return await settle(h);
      })(), wall]);
    } catch (e) { throw fail(e); } finally { clearTimeout(timer); }
  };

  const sb: Sandbox = {
    eval: (code) => run(() => vm.unwrapResult(slice(() => vm.evalCode(code, "sandbox.js")))),
    call: (name, ...args) => run(() => {
      const f = vm.getProp(vm.global, name);
      const hs = args.map(fromJson);
      try {
        if (vm.typeof(f) !== "function") throw new SandboxError("script", `${name} is not a function`);
        return vm.unwrapResult(slice(() => vm.callFunction(f, vm.undefined, ...hs)));
      } finally { f.dispose(); hs.forEach((h) => h.dispose()); }
    }),
    dispose() {
      if (dead) return; dead = true;
      try { parse.dispose(); json.dispose(); vm.dispose(); rt.dispose(); } catch { /* handles still held by a pending call: the module frees them with the heap */ }
    },
  };
  return sb;
}
