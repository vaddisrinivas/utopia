import { createElement, type ComponentType } from "react";
import type { UtopiaPackage } from "./package";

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
  /** Runs a tool on its form's values; null when there is no such tool. */
  run(id: string, form: Record<string, unknown>, io: FileIO): Promise<Shown> | null;
  /** Rendered once at the app root (phones: the hidden WebView tools run in). */
  view?: ComponentType;
};
let host: ToolHost | null = null;
export const registerTools = (h: ToolHost) => void (host = h);
export const toolApps = () => host?.apps() ?? [];
export const toolGroup = (id: string) => host?.group(id);
export const runTool = (id: string, form: Record<string, unknown>, io: FileIO) => host?.run(id, form, io) ?? null;
export const ToolsView = () => (host?.view ? createElement(host.view) : null);

/** True only for an unmodified built-in tool app (same id and same package), so a look-alike can't skip consent. */
export const isToolApp = (p: UtopiaPackage) => { const t = p.utopia.id.startsWith("tool-") && toolApps().find((a) => a.utopia.id === p.utopia.id); return !!t && JSON.stringify(t) === JSON.stringify(p); };
/** Installed tool apps are saved copies: bring any out-of-date one up to the current built-in version. Returns how many changed. */
export function refreshToolApps(lib: { all(): UtopiaPackage[]; install(p: UtopiaPackage): void }) {
  const mine = lib.all().filter((a) => a.utopia.id.startsWith("tool-"));
  if (!mine.length) return 0;
  const now = new Map(toolApps().map((a) => [a.utopia.id, a]));
  const stale = mine.flatMap((a) => { const t = now.get(a.utopia.id); return t && JSON.stringify(t) !== JSON.stringify(a) ? [t] : []; });
  stale.forEach((t) => lib.install(t));
  return stale.length;
}

export { b64, unb64 } from "./base64";
