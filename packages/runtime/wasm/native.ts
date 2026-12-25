// Native backend: the same interface over modules/utopia-sandbox (quickjs-ng via JSI). Metro/Hermes only; the module installs
// globalThis.__utopiaSandbox. Host calls come back to JS here, so the permission check is the same makeDispatcher as everywhere.
import { DEFAULT_LIMITS, SandboxError, type Json, type Sandbox, type SandboxLimits } from "./types";

export interface NativeBinding {
  create(names: string[], limits: Required<SandboxLimits>, hostCall: (cid: number, name: string, argsJson: string) => void): number;
  eval(h: number, code: string): string; // JSON of {ok,v}|{ok:false,kind,e}, or {ok,pending:id} when the result needs a host answer first
  call(h: number, fn: string, argsJson: string): string;
  settle(h: number, cid: number, ok: boolean, json: string): void; // answer a host call
  result(h: number, id: number): string; // the JSON of a pending result once it is ready, else ""
  dispose(h: number): void;
}

export const nativeBinding = (): NativeBinding | undefined => (globalThis as { __utopiaSandbox?: NativeBinding }).__utopiaSandbox;

export function createNative(b: NativeBinding, names: string[], dispatch: (n: string, a: Json[]) => Promise<Json>, limits?: SandboxLimits): Sandbox {
  const L = { ...DEFAULT_LIMITS, ...limits };
  let h = -1; let dead = false;
  const waiting = new Map<number, { ok: (s: string) => void; no: (e: Error) => void }>();
  const answer = (cid: number, ok: boolean, json: string) => {
    b.settle(h, cid, ok, json);
    for (const [id, w] of waiting) {
      const s = dead ? "" : b.result(h, id);
      if (s) { waiting.delete(id); w.ok(s); }
    }
  };
  h = b.create(names, L, (cid, name, argsJson) => {
    dispatch(name, JSON.parse(argsJson)).then((v) => answer(cid, true, JSON.stringify(v) ?? "null"), (e) => answer(cid, false, String(e?.message ?? e)));
  });
  const answered = (s: string) => JSON.parse(s); // the engine's own reply: {ok, v} or {ok, kind, e}, or {pending: id}
  const read = (r: ReturnType<typeof answered>): Json => { if (!r.ok) throw new SandboxError(r.kind ?? "script", r.e); return r.v; };
  const out = (s: string): Json | Promise<Json> => {
    const r = answered(s), id = (r as { pending?: number }).pending;
    return id === undefined ? read(r) : new Promise<string>((ok, no) => waiting.set(id, { ok, no })).then((done) => read(answered(done)));
  };
  const guard = () => { if (dead) throw new SandboxError("disposed", "sandbox disposed"); };
  const run = async (f: () => string): Promise<Json> => { // the whole call, host waits included: past it the sandbox is gone, and no later call is made
    guard();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wall = new Promise<never>((_, no) => { timer = setTimeout(() => { no(new SandboxError("timeout", "wall-clock limit")); sb.dispose(); }, L.wallMs); });
    try { return await Promise.race([out(f()), wall]); } finally { clearTimeout(timer); }
  };
  const sb: Sandbox = {
    eval: (code) => run(() => b.eval(h, code)),
    call: (fn, ...args) => run(() => b.call(h, fn, JSON.stringify(args))),
    dispose() {
      if (dead) return;
      dead = true;
      waiting.forEach((w) => w.no(new SandboxError("disposed", "sandbox disposed")));
      waiting.clear();
      b.dispose(h);
    },
  };
  return sb;
}
