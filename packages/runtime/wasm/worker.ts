// Web backend: the engine runs in a dedicated Worker; host calls cross over postMessage and are checked on the main thread.
import { createEngine } from "./engine";
import { makeDispatcher, SandboxError, type Json, type Sandbox, type SandboxLimits, type SandboxOptions } from "./types";

/** Anything with postMessage and onmessage: a Worker, a MessagePort, a test channel. */
export interface Endpoint { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null; onerror?: ((e: { message?: string }) => void) | null }

type ToWorker = { t: "init"; names: string[]; limits?: SandboxLimits } | { t: "eval"; id: number; code: string } | { t: "call"; id: number; fn: string; args: Json[] } | { t: "host"; cid: number; ok: boolean; v?: Json; e?: string } | { t: "dispose" };
type FromWorker = { t: "ready" } | { t: "failed"; e: string } | { t: "result"; id: number; ok: boolean; v?: Json; kind?: SandboxError["kind"]; e?: string } | { t: "host"; cid: number; name: string; args: Json[] };

/** Worker side (the worker script calls this with `self`). */
export function serve(ep: Endpoint): void {
  const pending = new Map<number, { ok: (v: Json) => void; no: (e: Error) => void }>();
  let n = 0; let sb: Sandbox | undefined;
  const send = (m: FromWorker) => ep.postMessage(m);
  ep.onmessage = async ({ data }) => {
    const m = data as ToWorker;
    if (m.t === "init") {
      try {
        sb = await createEngine(m.names, (name, args) => new Promise((ok, no) => { const cid = ++n; pending.set(cid, { ok, no }); send({ t: "host", cid, name, args }); }), m.limits);
        send({ t: "ready" });
      } catch (e) { send({ t: "failed", e: String((e as Error).message) }); }
    } else if (m.t === "host") {
      const p = pending.get(m.cid); pending.delete(m.cid);
      if (m.ok) p?.ok(m.v as Json); else p?.no(new Error(m.e));
    } else if (m.t === "eval" || m.t === "call") {
      try { const v = await (m.t === "eval" ? sb!.eval(m.code) : sb!.call(m.fn, ...m.args)); send({ t: "result", id: m.id, ok: true, v }); }
      catch (e) { send({ t: "result", id: m.id, ok: false, kind: (e as SandboxError).kind ?? "script", e: String((e as Error).message) }); }
    } else if (m.t === "dispose") { sb?.dispose(); }
  };
}

/** Main-thread side. */
export function connect(ep: Endpoint, o: SandboxOptions, names: string[]): Promise<Sandbox> {
  const dispatch = makeDispatcher(o);
  const calls = new Map<number, { ok: (v: Json) => void; no: (e: Error) => void }>();
  let id = 0; let dead = false;
  const post = (m: ToWorker) => ep.postMessage(m);
  return new Promise((ready, broke) => {
    const stop = (why: Error) => { dead = true; calls.forEach((c) => c.no(why)); calls.clear(); };
    const lost = (e: string) => { const why = new SandboxError("script", `The sandbox stopped: ${e}`); stop(why); (ep as { terminate?: () => void }).terminate?.(); broke(why); };
    ep.onerror = (e) => lost(e.message || "its worker failed");
    ep.onmessage = ({ data }) => {
      const m = data as FromWorker;
      if (m.t === "ready") ready(sb);
      else if (m.t === "failed") lost(m.e);
      else if (m.t === "result") { const c = calls.get(m.id); calls.delete(m.id); if (m.ok) c?.ok(m.v as Json); else c?.no(new SandboxError(m.kind ?? "script", m.e ?? "error")); }
      else if (m.t === "host") dispatch(m.name, m.args).then((v) => post({ t: "host", cid: m.cid, ok: true, v }), (e) => post({ t: "host", cid: m.cid, ok: false, e: String(e?.message ?? e) }));
    };
    const ask = (m: { t: "eval"; code: string } | { t: "call"; fn: string; args: Json[] }): Promise<Json> => {
      if (dead) return Promise.reject(new SandboxError("disposed", "sandbox disposed"));
      return new Promise((ok, no) => { const i = ++id; calls.set(i, { ok, no }); post({ ...m, id: i } as ToWorker); });
    };
    const sb: Sandbox = {
      eval: (code) => ask({ t: "eval", code }),
      call: (fn, ...args) => ask({ t: "call", fn, args }),
      dispose() { if (dead) return; dead = true; post({ t: "dispose" }); (ep as { terminate?: () => void }).terminate?.(); calls.forEach((c) => c.no(new SandboxError("disposed", "sandbox disposed"))); calls.clear(); },
    };
    post({ t: "init", names, limits: o.limits });
  });
}
