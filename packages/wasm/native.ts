// Native backend: the same interface over modules/utopia-sandbox (quickjs-ng via JSI). Metro/Hermes only; the module installs
// globalThis.__utopiaSandbox. Host calls come back to JS here, so the permission check is the same makeDispatcher as everywhere.
import { DEFAULT_LIMITS, SandboxError, type Json, type Sandbox, type SandboxLimits } from "./types";

export interface NativeBinding {
  create(names: string[], limits: Required<SandboxLimits>, hostCall: (cid: number, name: string, argsJson: string) => void): number;
  eval(h: number, code: string): string; // JSON of {ok,v}|{ok:false,kind,e}; a promise result is settled by native before returning via settle()
  call(h: number, fn: string, argsJson: string): string;
  settle(h: number, cid: number, ok: boolean, json: string): void; // answer a host call
  dispose(h: number): void;
}

export const nativeBinding = (): NativeBinding | undefined => (globalThis as { __utopiaSandbox?: NativeBinding }).__utopiaSandbox;

export function createNative(b: NativeBinding, names: string[], dispatch: (n: string, a: Json[]) => Promise<Json>, limits?: SandboxLimits): Sandbox {
  const L = { ...DEFAULT_LIMITS, ...limits };
  let h = -1; let dead = false;
  h = b.create(names, L, (cid, name, argsJson) => {
    dispatch(name, JSON.parse(argsJson)).then((v) => b.settle(h, cid, true, JSON.stringify(v)), (e) => b.settle(h, cid, false, String(e?.message ?? e)));
  });
  const out = (s: string): Json => { const r = JSON.parse(s); if (!r.ok) throw new SandboxError(r.kind ?? "script", r.e); return r.v; };
  const guard = () => { if (dead) throw new SandboxError("disposed", "sandbox disposed"); };
  return {
    eval: async (code) => { guard(); return out(b.eval(h, code)); },
    call: async (fn, ...args) => { guard(); return out(b.call(h, fn, JSON.stringify(args))); },
    dispose() { if (!dead) { dead = true; b.dispose(h); } },
  };
}
