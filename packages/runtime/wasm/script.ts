// An app's `script` op (ADR 0114): its body runs in a fresh QuickJS realm with no host functions. `args` goes in as JSON text, the answer comes back as JSON text.
import { createEngine } from "./engine";
import { SandboxError } from "./types";

const MEMORY = 32 << 20;

/** The answer as JSON text; undefined when the body returned nothing JSON can hold. */
export async function runScript(body: string, args: unknown, maxMs: number): Promise<string | undefined> {
  const sb = await createEngine([], () => Promise.reject(new SandboxError("permission", "scripts have no host functions")), { memoryBytes: MEMORY, timeoutMs: maxMs, wallMs: maxMs + 1000 })
    .catch(() => { throw new SandboxError("script", "scripts can't run on this device: its sandbox is missing"); });
  try {
    const out = await sb.eval(`var args = JSON.parse(${JSON.stringify(JSON.stringify(args ?? null))});
(function (text, run) { try { var r = run(); if (r && typeof r.then === "function") throw new TypeError("it must return data, not a promise"); return text(r); }
catch (e) { throw "" + ((e && e.message) || e); } })(JSON.stringify, function () {
${body}
})`); // the answer and any thrown value become text inside the realm, under its time limit, on every engine
    return typeof out === "string" ? out : undefined;
  } catch (e) {
    const { kind, message } = e as SandboxError;
    throw new SandboxError(kind ?? "script", kind === "timeout" ? `it ran over ${maxMs / 1000}s and was stopped` : kind === "memory" ? "it used too much memory and was stopped" : message);
  } finally { sb.dispose(); }
}
