// specs/apps/<id>.spec.json → apps/<id>.utopia.json (ADR 0089): compose the variant, lay the extras over it, check, stamp as generated.
//   tsx scripts/spec-build.mts          write every app   |   --check   exit 1 if any app differs from what its spec makes
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { withNeeds } from "./app-needs.mjs";
import { check, lint, rowLists, type UtopiaPackage } from "@utopia/runtime/package";
import { v1to2, v2to1 } from "@utopia/spec/src/v1to2";
import { listNeeds } from "@utopia/spec/src/needs";
import { schemaUrl } from "@utopia/util/brand";
import { bare, compose, drawn, hashOf, loadTemplate, MARK, type Built, type Variant } from "./lib/familygen.mjs";
import { CLASSES, devices } from "./lib/familyDevices.mjs";
import type { AppTest } from "./devkit.mts";
import { dated } from "@utopia/ai/family";
import { extras, withExtras, type Extras } from "./lib/decompile";

export type Spec = { spec: "1"; variant: Variant; extras?: Extras; tests?: AppTest[] }; // `tests` is copied to the app's top-level `tests` (scripts/devkit.mts convention; scripts/gen-app-tests.mts writes it)
/** The app a spec makes: its family composed with the extras laid over. A shell family's screens are all its own, so nothing is added to them. */
export const makeApp = (s: Spec) => {
  const app = withExtras(bare(s.variant), structuredClone(s.extras ?? {})) as unknown as Built;
  return (loadTemplate(s.variant.family)?.shell ? dated(app, s.variant) : drawn(app, s.variant)) as unknown as UtopiaPackage;
};
/** Which shell family holds an app no parts family makes yet (specs/shell.json lists the turns and calendar apps; no list = singleton, else listed). */
const shellOf = (p: { utopia: { id: string; lists?: object } }): string => { const m = JSON.parse(readFileSync("specs/shell.json", "utf8")) as Record<string, string[]>; return Object.keys(m).find((f) => m[f].includes(p.utopia.id)) ?? (Object.keys(p.utopia.lists ?? {}).length ? "listed" : "singleton"); };
/** The spec of an app that no parts family makes: a shell family plus the app's pieces as extras (no `whole`). `known`/`unstamped` are kept from the old spec. */
export function shellSpec(whole: Record<string, unknown>, keep: Pick<Extras, "known" | "unstamped"> = {}): Spec {
  const p = v2to1(JSON.parse(JSON.stringify(whole))) as unknown as { name: string; description: string; utopia: { id: string; icon: string; color: string; category?: string; lists?: object } };
  const u = p.utopia, variant = { family: shellOf(p), id: u.id, name: p.name, desc: p.description, icon: u.icon, color: u.color, ...(u.category ? { category: u.category } : {}) } as Variant;
  const x = extras(p, compose(variant)) as Extras; delete x.data; x.order = Object.keys(u); x.rootOrder = Object.keys(p); const root = Object.fromEntries(Object.entries(p).filter(([k]) => !(["name", "description", "utopia", "messages"].includes(k)))); if (Object.keys(root).length) x.root = root; // the surfaces carry their own data model
  return { spec: "1", variant, extras: { ...x, ...(keep.known?.length ? { known: keep.known } : {}), ...(keep.unstamped ? { unstamped: true } : {}) } };
}
/** `targets.notOn` for a family: each device class it rules out, with the reason (catalog/families/devices.json, FAM2). Empty for most apps. */
const DEV = devices();
export const notOnOf = (family: string): Record<string, string> => Object.fromEntries(CLASSES.flatMap((c) => { const r = DEV.families[family]?.[c]; return r?.how === "unsupported" ? [[c, r.reason ?? "not supported"]] : []; }));
const withNotOn = (u: Record<string, unknown>, family: string) => { const n = notOnOf(family); return Object.keys(n).length ? { ...u, targets: { ...(u.targets as object), notOn: n } } : u; };
export function buildSpec(s: Spec): string {
  const pkg = makeApp(s);
  const seeds = rowLists(pkg); if (seeds.length) pkg.utopia.sample = [...(pkg.utopia.sample ?? []), ...seeds]; // the starting rows are sample data (ADR 0089)
  listNeeds(pkg);
  const problems = [...check(pkg, false, true), ...lint(pkg)].filter((x) => !s.extras?.known?.includes(x));
  if (problems.length) throw new Error(`${s.variant.id}: ${problems.slice(0, 3).join("; ")}`);
  const T = s.tests?.length ? { tests: s.tests } : {};
  if (s.extras?.unstamped) return JSON.stringify(withNeeds({ $schema: schemaUrl(), ...(v1to2(pkg as never) as { utopia: object }), ...T }));
  const body = v1to2(pkg as never) as { utopia: Record<string, unknown> };
  return JSON.stringify(withNeeds({ $schema: schemaUrl(), ...body, ...T, utopia: { ...withNotOn(body.utopia, s.variant.family), [MARK]: { family: s.variant.family, spec: hashOf(s) } } }));
}
if (process.argv[1]?.endsWith("spec-build.mts")) {
  const dir = "specs/apps", bad: string[] = [], ids = process.argv.slice(2).filter((x) => !x.startsWith("--")); // ids limit a build to those apps
  let n = 0;
  for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith(".spec.json") && (!ids.length || ids.includes(x.replace(".spec.json", "")))).sort() : []) {
    const s = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Spec, file = `apps/${s.variant.id}.utopia.json`;
    const text = buildSpec(s);
    if (process.argv.includes("--check")) { if (!existsSync(file) || readFileSync(file, "utf8") !== text) bad.push(`${file} differs from ${f}: run npx tsx scripts/spec-build.mts`); } else writeFileSync(file, text);
    n++;
  }
  if (bad.length) { console.error(bad.join("\n")); process.exit(1); }
  console.log(`${process.argv.includes("--check") ? "checked" : "built"} ${n} apps`);
}
