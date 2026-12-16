// App modules, shared libraries and versioned imports (ADR 0067). Pure: no files, no runtime.
import semver from "semver";
// A library is a package (ADR 0068) holding modules; an app's `imports` name one by id and a semver range, and the highest version in range wins (no lockfile).
export type Module = { components?: string[]; logic?: string[]; shapes?: Record<string, object>; exports?: string[] };
export type Import = { from: string; version: string; as?: string; only?: string[] };
export type Lib = { id: string; version: string; modules?: Record<string, Module>; imports?: Import[] };
export type Resolved = { from: string; version: string; name: string; module: string; def: Module };

/** Does `version` satisfy the range? Undefined: the version or the range is not valid. */
export const satisfies = (version: string, range: string): boolean | undefined => (semver.valid(version) && semver.validRange(range) ? semver.satisfies(version, range) : undefined);

/** The highest version of `id` among `libs` inside `range`. */
export function pick(libs: Lib[], id: string, range: string): Lib | undefined {
  const of = libs.filter((l) => l.id === id && semver.valid(l.version)), best = semver.maxSatisfying(of.map((l) => l.version), range);
  return of.find((l) => l.version === best);
}

export type Loaded = { problems: string[]; libs: Lib[]; modules: Record<string, Resolved> };

/** Resolve an app's imports (and theirs) against the libraries on hand. Problems are sentences for `utopia-check`: unknown library, no version in range, bad range, import cycle, unknown or unexported module. */
export function resolveImports(app: { id?: string; imports?: Import[]; modules?: Record<string, Module> }, available: Lib[]): Loaded {
  const problems: string[] = [], libs: Lib[] = [], modules: Record<string, Resolved> = {};
  const seen = new Set<string>();
  const walk = (imports: Import[] | undefined, path: string[], where: string, top: boolean): void => {
    (imports ?? []).forEach((imp, i) => {
      const at = `${where}/imports/${i}`;
      if (!semver.validRange(imp.version)) return void problems.push(`${at}: "${imp.version}" is not a valid version range`);
      if (!available.some((l) => l.id === imp.from)) return void problems.push(`${at}: unknown library ${imp.from}`);
      const lib = pick(available, imp.from, imp.version);
      if (!lib) return void problems.push(`${at}: ${imp.from} has no version in ${imp.version} (have ${available.filter((l) => l.id === imp.from).map((l) => l.version).join(", ")})`);
      if (path.includes(lib.id)) return void problems.push(`${at}: import cycle ${[...path, lib.id].join(" -> ")}`);
      if (!libs.includes(lib)) libs.push(lib);
      if (top) {
        const prefix = imp.as ?? lib.id, offered = Object.entries(lib.modules ?? {});
        for (const o of imp.only ?? []) if (!lib.modules?.[o]) problems.push(`${at}: ${lib.id}@${lib.version} has no module ${o}`);
        for (const [name, def] of offered) if (!imp.only || imp.only.includes(name)) {
          const key = `${prefix}.${name}`;
          if (modules[key]) problems.push(`${at}: ${key} is imported twice`);
          else modules[key] = { from: lib.id, version: lib.version, name: key, module: name, def };
        }
      }
      if (seen.has(`${lib.id}@${lib.version}`) && !top) return;
      seen.add(`${lib.id}@${lib.version}`);
      walk(lib.imports, [...path, lib.id], `${lib.id}@${lib.version}`, false);
    });
  };
  walk(app.imports, app.id ? [app.id] : [], "", true);
  for (const [name, m] of Object.entries(app.modules ?? {})) for (const e of m.exports ?? []) if (!(m.components ?? []).includes(e) && !(m.logic ?? []).includes(e) && !(m.shapes && e in m.shapes)) problems.push(`/modules/${name}: exports ${e}, which it does not hold`);
  return { problems, libs, modules };
}

/** Problems with an app's own modules and imports, read against the libraries on hand. Spec 2 apps have neither, so none. */
export const moduleProblems = (app: unknown, available: Lib[]): string[] =>
  app && typeof app === "object" && ("modules" in app || "imports" in app) ? resolveImports(app as never, available).problems : [];

/** A library file: `{ id, version, modules?, imports? }` (the package body of ADR 0068). */
export const asLib = (j: unknown): Lib | undefined => {
  const o = j as Partial<Lib> | null;
  return o && typeof o.id === "string" && typeof o.version === "string" && semver.valid(o.version) ? (o as Lib) : undefined;
};
