// Shared logic for the app-builder dev kit (scripts/dev.mts, scripts/test-app.mts, scripts/format.mts).
// It only reads the core: parsePackage/check/lint from packages/runtime/package and the headless AppRuntime.
// Convention for the two optional top-level keys an app file may declare (siblings of name/description/messages/utopia,
// so they are never a lint warning — lint() only knows utopia.* keys, and check() ignores extra top-level keys):
//   "examples": [{ "name": "…", "data"?: <saved data> }]            opens the app on that data; passes if nothing fails
//   "tests":    [{ "name": "…", "data"?, "run"?: <steps>, "expect"?: { "<pointer>": value } }]
//     run step: "actionName" or { "action": "name", "event"?: { … } } — the `/$event/…` an action reads
//     expect:  JSON pointer → the value that path must deep-equal after the run
import { existsSync, readFileSync } from "node:fs";
import { getAt, parsePointer } from "@utopia/a2ui/pointer";
import { A2UI_VERSION, type JsonObject } from "@utopia/a2ui/types";
import { CAPABILITIES, LEVEL, lacking, parsePackage, validatePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { parseText } from "@utopia/blocks/yaml";
import { majorOf, v2to1 } from "@utopia/spec/src/v1to2";
import type { RuntimeHost } from "@utopia/runtime/runtime";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";

export type RunStep = string | { action: string; event?: Record<string, unknown> };
export type AppTest = { name?: string; data?: JsonObject; run?: RunStep[]; expect?: Record<string, unknown> };
export type AppExample = { name?: string; data?: JsonObject };
export type WithCases = { examples?: AppExample[]; tests?: AppTest[] };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (isObj(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const equal = (a: unknown, b: unknown) => stable(a) === stable(b);
/** An app file (spec 2) as the runtime holds it; what is already compiled passes through. */
const compiled = <T,>(x: T): T => (isObj(x) && majorOf(x) === "2" ? (v2to1(x) as T) : x);

/** Parse an app file (JSON, or YAML for `.utopia.yaml`); throws with a readable message if it isn't either. */
export function loadApp(file: string): unknown {
  try {
    return parseText(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`not JSON or YAML: ${(e as Error).message}`);
  }
}

/** The same check()+lint() split validate.mts prints: errors refuse install, warnings install but the catalog gate refuses. */
export function validate(input: unknown, appsDir = "apps"): { errors: string[]; warnings: string[] } {
  const provider = (id: string) => { const f = [appsDir, "games"].map((d) => `${d}/${id}.utopia.json`).find((x) => existsSync(x)); return f ? compiled(JSON.parse(readFileSync(f, "utf8")) as UtopiaPackage) : undefined; }; // an app may read a game's list too
  const { errors, warnings } = validatePackage(input, { lint: true, provider });
  return { errors, warnings };
}

export type CaseResult = { kind: "example" | "test"; name: string; ok: boolean; problems: string[] };

const dispatch = (rt: AppRuntime, step: RunStep) => {
  const action = typeof step === "string" ? step : step.action;
  const context = typeof step === "string" ? {} : step.event ?? {};
  return rt.onAction({ version: A2UI_VERSION, action: { name: action, surfaceId: rt.current, sourceComponentId: "test", timestamp: "", context } });
};

/** Open each example and run each test against a headless AppRuntime. Never evaluates app data as code. */
/** `host`: what stands in for the device (a buzz or a reminder does nothing). */
export async function runCases(file: UtopiaPackage & WithCases, host: RuntimeHost = { native: async () => undefined }): Promise<{ results: CaseResult[]; failed: boolean }> {
  const pkg = compiled(file);
  await loadTypes(pkg); // as the app page does when it opens: without it every app with money or dates failed its own tests
  const results: CaseResult[] = [];
  const examples = Array.isArray(pkg.examples) ? pkg.examples : [];
  const tests = Array.isArray(pkg.tests) ? pkg.tests : [];
  for (const [i, ex] of examples.entries()) {
    const rt = new AppRuntime(pkg, isObj(ex?.data) ? ex.data : undefined, {});
    results.push({ kind: "example", name: ex?.name ?? `example ${i}`, ok: !rt.failures.length && !rt.errors.length, problems: [...rt.failures, ...rt.errors.map((e) => `${e.path ?? ""}: ${e.message}`)] });
  }
  for (const [i, t] of tests.entries()) {
    const problems: string[] = [];
    const rt = new AppRuntime(pkg, isObj(t?.data) ? t.data : undefined, { ...host, toast: () => {}, failed: () => {} });
    for (const step of Array.isArray(t?.run) ? t.run : []) await dispatch(rt, step);
    problems.push(...rt.failures);
    for (const [ptr, want] of Object.entries(isObj(t?.expect) ? t.expect : {})) {
      const seg = parsePointer(ptr);
      if (!seg) { problems.push(`expect: bad pointer ${ptr}`); continue; }
      const got = getAt(rt.data, seg);
      if (!equal(got, want)) problems.push(`expect ${ptr}: got ${stable(got)}, want ${stable(want)}`);
    }
    results.push({ kind: "test", name: t?.name ?? `test ${i}`, ok: !problems.length, problems });
  }
  return { results, failed: results.some((r) => !r.ok) };
}

/** The app file format stamp: the level this Utopia speaks (LEVEL) and what the app itself asks for. */
export function formatVersion(input: unknown) {
  const p = isObj(input) && isObj((input as UtopiaPackage).utopia) ? compiled(input as UtopiaPackage) : undefined;
  return {
    format: "utopia-v1", // packages/spec/utopia-v1.schema.json ($id utopia-v1.schema.json, bundle-local)
    level: LEVEL, // the format level this Utopia speaks; an app's utopia.needs must be ≤ this to install
    needs: p ? p.utopia.needs ?? 0 : undefined, // a level (number) or the feature names the app can't run without
    wants: p?.utopia.wants, // feature names it would like but works without
    missing: p ? lacking([...(Array.isArray(p.utopia.needs) ? p.utopia.needs : []), ...(p.utopia.wants ?? [])]) : undefined, // of those, what this Utopia lacks (needs ones refuse the app, wants ones degrade)
    capabilities: [...CAPABILITIES].sort(), // everything this Utopia has, by name
    dataVersion: p ? p.utopia.dataVersion ?? 0 : undefined, // shape of the saved data (migrations, N12)
  };
}

/** `--migrate` stub: data migrations live in the app file and run on the device, not here (N12). */
export const MIGRATE_HINT =
  "Data migrations are declared in the app file and run on the device when the app opens, not from this kit.\n" +
  "Raise utopia.dataVersion and add utopia.migrations[<new version>] = [ops] that reshape the saved data (see N12,\n" +
  "packages/runtime/runtime.ts migrate()). Run `test-app` with an `examples` entry carrying old-shape data to check they apply.";

/** Try parsePackage so a hard failure (check errors) reads the same everywhere. */
export const parseOrThrow = (input: unknown) => parsePackage(input);
