// Load an app's modules and imports at open time (ADR 0067). Resolution is the spec's; this adds the names an app can use.
import { resolveImports, type Import, type Lib, type Module, type Resolved } from "@utopia/spec/src/modules";
export { satisfies, pick, resolveImports, moduleProblems, asLib, type Import, type Lib, type Module, type Resolved } from "@utopia/spec/src/modules";

export type AppModules = { has: (name: string) => boolean; get: (name: string) => Resolved | undefined; names: () => string[]; libs: Lib[]; own: Record<string, Module> };

/** Modules an app can use: its own (by name) and each import's (as `prefix.name`). Throws on anything `utopia-check` would refuse, so an app that passed the check opens. */
export function loadModules(app: { id?: string; imports?: Import[]; modules?: Record<string, Module> }, available: Lib[]): AppModules {
  const { problems, libs, modules } = resolveImports(app, available);
  if (problems.length) throw new Error(problems.join("; "));
  const own = app.modules ?? {};
  return { libs, own, names: () => [...Object.keys(own), ...Object.keys(modules)], has: (n) => n in own || n in modules, get: (n) => modules[n] ?? (own[n] ? { from: app.id ?? "", version: "", name: n, module: n, def: own[n] } : undefined) };
}
