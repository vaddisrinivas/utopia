// The assistant's `run` tool (ADR 0114): its snippet in a fresh QuickJS realm. The API it sees is host functions (each returns a promise);
// it gets back what the snippet console.logged and its last expression's value. Not on phones: the native engine can't await a host call yet.
import { parse } from "acorn";
import { createEngine } from "./engine";
import { nativeBinding } from "./native";
import { SandboxError, type Json } from "./types";
import { UserError } from "@utopia/util/say";
import { LIMITS as LIMITS_TABLE } from "@utopia/spec/src/format";

export type ProgramRun = { output: string[]; value?: string; error?: Error };
export type ProgramLimits = { timeoutMs?: number; wallMs?: number };
const LIMITS = { memoryBytes: 64 << 20, timeoutMs: 5000, wallMs: 300_000 };
const CALLS_AT_ONCE = 1000;
const OUTPUT_CHARS = LIMITS_TABLE.runOutputKChars * 1000;

const PRELUDE = `Object.assign(globalThis, host);
globalThis.__show = (v) => { if (v === undefined || typeof v === "string") return v; if (v instanceof Error) return v.name + ": " + v.message; try { return JSON.stringify(v) ?? String(v); } catch { return String(v); } };
globalThis.console = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((k) => [k, (...a) => void host.__log(a.map((x) => String(__show(x))).join(" "))]));`;

/** Top-level await and a last-expression value, as a console has: the snippet becomes the body of an async function that returns its last expression. */
function asBody(code: string): string {
  const last = (parse(code, { ecmaVersion: "latest", allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true }) as unknown as { body: { type: string; start: number; end: number; expression?: { start: number; end: number } }[] }).body.at(-1);
  const x = last?.type === "ExpressionStatement" ? last.expression! : undefined;
  return x ? `${code.slice(0, last!.start)}return (${code.slice(x.start, x.end)});${code.slice(last!.end)}` : code;
}

export async function runProgram(code: string, api: Record<string, unknown>, limit: ProgramLimits = {}): Promise<ProgramRun> {
  const output: string[] = [], pending = new Set<Promise<unknown>>();
  let logged = 0, flooded = false;
  const { wallMs } = { ...LIMITS, ...limit }, end = Date.now() + wallMs;
  const log = (line: unknown) => { if (logged < OUTPUT_CHARS) { output.push(String(line).slice(0, OUTPUT_CHARS - logged)); logged += String(line).length + 1; } };
  const fns: Record<string, unknown> = { ...api, __log: log };
  try {
    if (nativeBinding() || globalThis.navigator?.product === "ReactNative") throw new UserError("running code isn't available on phones yet");
    const sb = await createEngine(Object.keys(fns), (name, args) => {
      if (name !== "__log" && pending.size >= CALLS_AT_ONCE) { flooded = true; return Promise.reject(new Error("too many calls at once")); }
      const p = (async () => ((await (fns[name] as (...a: Json[]) => unknown)(...args)) ?? null) as Json)(); // called at once, so calls happen in the order written
      pending.add(p);
      void p.then(() => pending.delete(p), () => pending.delete(p));
      return p;
    }, { ...LIMITS, ...limit });
    try {
      await sb.eval(PRELUDE);
      const value = await sb.eval(`(async () => {\n${asBody(code)}\n})().then(__show)`);
      while (pending.size) { // a call the snippet didn't await still finishes, inside the same total time
        if (Date.now() > end) throw new SandboxError("timeout", "wall-clock limit");
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([Promise.allSettled([...pending]), new Promise((r) => { timer = setTimeout(r, end - Date.now()); })]);
        clearTimeout(timer);
        await new Promise((r) => setTimeout(r, 0));
      }
      if (flooded) throw new SandboxError("script", "too many calls at once: the rest were not made");
      return { output, ...(typeof value === "string" && { value }) };
    } finally { sb.dispose(); }
  } catch (e) { return { output, error: e as Error }; }
}
