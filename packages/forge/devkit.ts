// Devkit (ADR 0067): state inspector with time travel, hot reload, debugger, editor schemas. Pure: the CLI/shell wire it to files and the screen.
// Reuses the SDK (compile, problems, validateFile) and the runtime's explain; builds and checks stay in sdk/bin/build.mts and utopia-check.
import { compile, problems, type AppDef, type AppFile } from "@utopia/sdk/src";
import { validateFile } from "@utopia/sdk/src/validate";
import type { Lib } from "@utopia/spec/src/modules";
import { v2to1 } from "@utopia/spec/src/v1to2";
import { explainValue, sources, whatIf } from "@utopia/runtime/explain";
import type { UtopiaPackage } from "@utopia/runtime/package";

type Data = Record<string, unknown>;
export type Change = { path: string; before: unknown; after: unknown };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);
/** Paths whose value differs: objects descend, anything else (lists included) is one change. */
export function changes(a: unknown, b: unknown, at = ""): Change[] {
  if (isObj(a) && isObj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => changes(a[k], b[k], `${at}/${k}`));
  return same(a, b) ? [] : [{ path: at || "/", before: a, after: b }];
}

// ---- state inspector with time travel ---------------------------------------------------------------------------
export type Entry = { label: string; data: Data; at: number };
/** Every state the app went through (label = the action that made it). back/forward/jump move the cursor and return the state to show; recording after going back drops the abandoned future. */
export function timeline(start: Data, max = 500) {
  const entries: Entry[] = [{ label: "start", data: structuredClone(start), at: 0 }];
  let cursor = 0;
  const go = (i: number) => ((cursor = Math.max(0, Math.min(entries.length - 1, i))), entries[cursor]!);
  return {
    entries,
    get cursor() { return cursor; },
    get current() { return entries[cursor]!; },
    record(label: string, data: Data, at = Date.now()) {
      entries.splice(cursor + 1);
      entries.push({ label, data: structuredClone(data), at });
      if (entries.length > max) entries.splice(0, entries.length - max);
      cursor = entries.length - 1;
      return entries[cursor]!;
    },
    back: () => go(cursor - 1),
    forward: () => go(cursor + 1),
    jump: go,
    diff: (i: number, j: number) => changes(entries[i]?.data, entries[j]?.data),
  };
}

// ---- hot reload -------------------------------------------------------------------------------------------------
export type Reload = { ok: boolean; file: AppFile | undefined; data: Data; errors: string[]; changed: string[] };
/** An edited app (typed def or compiled file) replaces the running one only if it is valid; the running data stays. Broken edits keep the old app and say why. `changed` = top-level fields that differ. */
export function hotReload(prev: AppFile | undefined, next: AppDef | AppFile, data: Data, libs: Lib[] = []): Reload {
  const isDef = "screens" in next, errors = isDef ? problems(next as AppDef) : [];
  const file = isDef ? compile(next as AppDef) : (next as AppFile);
  errors.push(...validateFile(file as never, libs));
  if (errors.length) return { ok: false, file: prev, data, errors, changed: [] };
  const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(file)]);
  return { ok: true, file, data, errors: [], changed: [...keys].filter((k) => !same((prev as Data | undefined)?.[k], (file as Data)[k])) };
}

// ---- debugger ---------------------------------------------------------------------------------------------------
/** Why `path` has its value: the rows it counted/left out, what it reads, which actions write it. `set` previews a what-if (nothing saved). */
export function inspect(file: AppFile, data: Data, path: string, set?: unknown) {
  const pkg = v2to1(file as never) as unknown as UtopiaPackage;
  return { explained: explainValue(pkg, data as never, path), sources: sources(pkg, path), ...(set !== undefined ? { whatIf: whatIf(pkg, data as never, path, set) } : {}) };
}

// ---- editor support ---------------------------------------------------------------------------------------------
/** Settings for the json.schemas list of VS Code and the like: app files and shared libraries get the contract schemas, so completion and errors come from the same source as utopia-check. */
export const editorSchemas = (root = ".") => [
  { fileMatch: ["*.utopia.json"], url: `${root}/spec/v3/app.schema.json` },
  { fileMatch: ["*.utopia.json"], url: `${root}/packages/spec/v2/app.schema.json` },
  { fileMatch: ["*.demo.json"], url: `${root}/spec/v3/demo.schema.json` },
];
