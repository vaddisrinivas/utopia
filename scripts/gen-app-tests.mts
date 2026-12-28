// Derive one smoke test per app spec from the app's own data schema (ADR 0109): the app opens on example data with no check/lint failure.
//   tsx scripts/gen-app-tests.mts [id…]   write `tests` into specs/apps/<id>.spec.json (then run spec-build)  |   --check   exit 1 if a kept app's smoke test is stale
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { makeApp, type Spec } from "./spec-build.mts";
import { loadTypes } from "@utopia/runtime/typefns";
import { v1to2 } from "@utopia/spec/src/v1to2";
import { runCases, type AppTest } from "./devkit.mts";
import { KEPT } from "./lib/catalog";

export const NAME = "smoke: opens on example data";
type S = { type?: string | string[]; format?: string; enum?: unknown[]; default?: unknown; properties?: Record<string, S>; items?: S; minimum?: number };
/** The smallest value that satisfies a JSON Schema node: default, first enum, one array item, zero/empty/false. */
export function example(s: S | undefined): unknown {
  if (!s) return null;
  if (s.default !== undefined) return s.default;
  if (s.enum?.length) return s.enum[0];
  const t = Array.isArray(s.type) ? s.type[0] : s.type;
  if (t === "object" || s.properties) return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, example(v)]));
  if (t === "array") return s.items ? [example(s.items)] : [];
  if (t === "number" || t === "integer") return s.minimum ?? 0;
  if (t === "boolean") return false;
  if (t === "string") return s.format === "date" ? "2026-01-01" : s.format === "date-time" ? "2026-01-01T00:00:00Z" : "x";
  return null;
}
export const smoke = (s: Spec): AppTest => {
  const data = ((v1to2(makeApp(s) as never) as { utopia: unknown }).utopia as { data?: { schema?: S } }).data?.schema;
  return { name: NAME, ...(data?.properties ? { data: example(data) as AppTest["data"] } : {}) };
};

if (process.argv[1]?.endsWith("gen-app-tests.mts")) {
  await loadTypes(); // the money and date functions, as an open app has them
  const dir = "specs/apps", check = process.argv.includes("--check"), ids = process.argv.slice(2).filter((x) => !x.startsWith("--")), bad: string[] = [];
  let n = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".spec.json") && (ids.length ? ids.includes(x.replace(".spec.json", "")) : !check || KEPT.has(x.replace(".spec.json", "")))).sort()) {
    const s = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Spec;
    const t = smoke(s), ok = !(await runCases({ ...(makeApp(s) as object), tests: [t] } as never)).failed; // an app that cannot open offline on example data (async computed, "loading") gets no smoke test
    const next = [...(ok ? [t] : []), ...(s.tests ?? []).filter((t) => t.name !== NAME)];
    if (JSON.stringify(next) !== JSON.stringify(s.tests)) { if (check) bad.push(`${f}: tests stale, run npx tsx scripts/gen-app-tests.mts`); else writeFileSync(`${dir}/${f}`, JSON.stringify({ ...s, tests: next }, null, 1) + "\n"); }
    n++;
  }
  if (bad.length) { console.error(bad.slice(0, 20).join("\n")); process.exit(1); }
  console.log(`${check ? "checked" : "wrote"} ${n} specs`);
}
