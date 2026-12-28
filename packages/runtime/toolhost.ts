import { createElement, type ComponentType } from "react";
import type { JsonObject } from "@utopia/a2ui";
import type { UtopiaPackage } from "@utopia/runtime/package";

/**
 * Built-in tools are optional: a package (packages/tools) registers here, and without it Utopia has no tool apps and runs the same.
 * The core knows only this shape; the tools know the core.
 */
export type FileIO = { read(uri: string): Promise<Uint8Array>; write(f: { name: string; mime: string; data: Uint8Array }): Promise<string> };
export type Shown = { text: string; files: { name: string; mime: string; size: number; uri: string }[]; ok: boolean };
export type ToolHost = {
  /** One app per tool, in shelf order. */
  apps(): UtopiaPackage[];
  /** The shelf a tool app sits on (Text, PDF…). */
  group(appId: string): string | undefined;
  /** Runs a tool on its form's values; null when there is no such tool. When `stop` aborts, the host must kill the run (web: terminate the Worker; phones: reload the WebView). */
  run(id: string, form: Record<string, unknown>, io: FileIO, stop?: AbortSignal): Promise<Shown> | null;
  /** Every tool's id, name and inputs (the offline catalog), for the assistant. */
  info?(): { id: string; name: string; summary?: string; in: { name: string; kind?: string }[] }[];
  /** Runs JavaScript in the QuickJS sandbox (./wasm/program.ts): no network, no device, only `globals`. For the assistant's `run` tool. */
  js?(code: string, globals: Record<string, unknown>): Promise<{ output: string[]; value?: string; error?: unknown }>;
  /** An app's `script` op: `body` with `args` in the QuickJS sandbox (./wasm/script.ts), its answer as JSON text. */
  script?(body: string, args: unknown, maxMs: number): Promise<string | undefined>;
  /** Rendered once at the app root (phones: the hidden WebView tools run in). */
  view?: ComponentType;
};
let host: ToolHost | null = null;
export const registerTools = (h: ToolHost) => void (host = h);
export const toolApps = () => host?.apps() ?? [];
export const toolGroup = (id: string) => host?.group(id);

/** What one tool run may use. Files in and out count in bytes; a tool can't see its own heap, so these bound what it is given and what it may hand back. */
export const TOOL_LIMITS = { ms: 120_000, readBytes: 256 << 20, writeBytes: 256 << 20, textChars: 8 << 20 };
export type ToolLimits = typeof TOOL_LIMITS;
/** Why a tool was stopped (the caller words it in the person's language): `time` (limit in ms), `input` or `output` (limit in bytes), `text` (limit in characters). */
export class ToolStopped extends Error {
  constructor(readonly why: "time" | "input" | "output" | "text", readonly limit: number) {
    super(`Tool stopped: over its ${why} limit (${limit})`);
  }
}

/**
 * Runs a tool under a watchdog: after `ms` it is stopped (the host kills it), and files read or written past the caps stop it too.
 * A stopped tool's late reads and writes fail, so it can't keep working behind the person's back.
 */
export function runTool(id: string, form: Record<string, unknown>, io: FileIO, limits: ToolLimits = TOOL_LIMITS): Promise<Shown> | null {
  const ac = new AbortController();
  let read = 0, wrote = 0, stopped: ToolStopped | undefined;
  const stop = (e: ToolStopped): never => { stopped ??= e; ac.abort(); throw stopped; };
  const guarded: FileIO = {
    read: async (u) => {
      if (stopped) throw stopped;
      const d = await io.read(u);
      return (read += d.length) > limits.readBytes ? stop(new ToolStopped("input", limits.readBytes)) : d;
    },
    write: async (f) => {
      if (stopped) throw stopped;
      return (wrote += f.data.length) > limits.writeBytes ? stop(new ToolStopped("output", limits.writeBytes)) : io.write(f);
    },
  };
  const run = host?.run(id, form, guarded, ac.signal);
  if (!run) return null;
  return new Promise<Shown>((ok, no) => {
    const timer = setTimeout(() => { stopped ??= new ToolStopped("time", limits.ms); ac.abort(); no(stopped); }, limits.ms);
    run.then((r) => (r.text.length > limits.textChars ? no(new ToolStopped("text", limits.textChars)) : ok(r)), (e) => no(stopped ?? e)).finally(() => clearTimeout(timer));
  });
}

export const toolInfo = () => host?.info?.() ?? [];
export const runSandboxed = (code: string, globals: Record<string, unknown>) => host?.js?.(code, globals) ?? null;
export const runScript = (body: string, args: unknown, maxMs: number) => host?.script?.(body, args, maxMs) ?? null;
export const ToolsView = () => (host?.view ? createElement(host.view) : null);

/** The tool that runs code in the tools' own interpreter: a person's playground, never run for an app or the assistant. */
export const CODE_TOOL = "javascript-playground";

/** True only for an unmodified built-in tool app (same id and same package), so a look-alike can't skip consent. */
export const isToolApp = (p: UtopiaPackage) => { const t = p.utopia.id.startsWith("tool-") && toolApps().find((a) => a.utopia.id === p.utopia.id); return !!t && JSON.stringify(t) === JSON.stringify(p); };
/** Installed tool apps are saved copies: bring any out-of-date one up to the current built-in version. Returns how many changed. Passwords and keys an older version saved with its data go. */
export function refreshToolApps(lib: { all(): UtopiaPackage[]; install(p: UtopiaPackage): void; change?(id: string, edit: (now: JsonObject) => JsonObject | void): unknown }) {
  const mine = lib.all().filter((a) => a.utopia.id.startsWith("tool-"));
  if (!mine.length) return 0;
  const now = new Map(toolApps().map((a) => [a.utopia.id, a]));
  const stale = mine.flatMap((a) => { const t = now.get(a.utopia.id); return t && JSON.stringify(t) !== JSON.stringify(a) ? [t] : []; });
  stale.forEach((t) => lib.install(t));
  for (const { utopia: { id } } of mine) {
    const secret = Object.keys((now.get(id)?.messages[0] as { createSurface?: { dataModel?: { $session?: object } } } | undefined)?.createSurface?.dataModel?.$session ?? {});
    if (secret.length) lib.change?.(id, (d) => (secret.some((k) => k in ((d.in ?? {}) as object)) ? { in: Object.fromEntries(Object.entries(d.in as JsonObject).filter(([k]) => !secret.includes(k))) as JsonObject } : undefined));
  }
  return stale.length;
}

