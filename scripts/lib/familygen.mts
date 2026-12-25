// Family templates → apps. A family template (catalog/families/<family>.template.json) lists parts (catalog/parts/*.json);
// a variant (catalog/variants/<family>/<id>.json) names one app: fields, seed, accent. compose() lays every part that fits the
// variant's fields into one spec-1 package (the shape forge writes), and the caller turns it into a spec-2 file. Pure and deterministic.
import { withNeeds } from "../app-needs.mjs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { check, lint, rowLists, type UtopiaPackage } from "@utopia/runtime/package";
import { v1to2 } from "@utopia/spec/src/v1to2";
import { listNeeds } from "@utopia/spec/src/needs";
import { schemaUrl } from "@utopia/util/brand";
import { useCatalog, applied, loadPart, loadTemplate, type Variant, compose } from "@utopia/ai/family";
export * from "@utopia/ai/family";
const partFile = (id: string) => `catalog/parts/${id}.json`;
useCatalog({ part: (id) => JSON.parse(readFileSync(partFile(id), "utf8")), template: (f) => JSON.parse(readFileSync(`catalog/families/${f}.template.json`, "utf8")) });
export const variantFiles = (): { family: string; id: string; file: string }[] =>
  !existsSync("catalog/variants") ? [] : readdirSync("catalog/variants", { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) =>
    readdirSync(`catalog/variants/${d.name}`).filter((f) => f.endsWith(".json")).sort().map((f) => ({ family: d.name, id: f.replace(/\.json$/, ""), file: `catalog/variants/${d.name}/${f}` })));

export const hashOf = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);

export type Matrix = { family: string; label: string; features: { n: number; area: string; name: string; status: "have" | "config" | "gap"; uses?: string[]; gap?: string }[] };
export const matrix = (family: string): Matrix => JSON.parse(readFileSync(`catalog/families/${family}.features.json`, "utf8"));
/** What the shell gives any app that declares a list: its import and export, history, conflicts, workflows' triggers on saved items, search. Counted for every app. */
const SHELL = new Set(["trigger:added", "trigger:changed", "trigger:removed", "trigger:connector", "doc:docs/guide/workflows.md", "doc:docs/guide/conflicts.md", "doc:docs/guide/importers.md", "doc:docs/guide/search.md", "op:import.csv", "op:library.export", "op:library.qr", "op:library.share", "op:history.restore", "op:conflicts.review", "op:removed.restore", "op:lock.lockTo", "doc:docs/guide/privacy.md"]);
export const provided = (parts: string[] = []) => new Set([...SHELL, ...parts.flatMap((p) => loadPart(p).provides ?? [])]);
export const covered = (m: Matrix, have: Set<string>) => m.features.filter((f) => f.status !== "gap" && (f.uses ?? []).every((u) => have.has(u)));


export const MARK = "x-utopia-generated";
/** The spec 2 file for a variant, with the marker that says a script made it. */
export function build(v: Variant): { file: string; text: string } {
  const pkg = compose(v) as unknown as UtopiaPackage;
  const seeds = rowLists(pkg); if (seeds.length) pkg.utopia.sample = [...(pkg.utopia.sample ?? []), ...seeds]; // a family template's starting rows are sample data (ADR 0089)
  listNeeds(pkg);
  const problems = [...check(pkg, false, true), ...lint(pkg)];
  if (problems.length) throw new Error(`${v.id}: ${problems.slice(0, 3).join("; ")}`);
  const body = v1to2(pkg as never) as { utopia: Record<string, unknown> };
  const stamped = { $schema: schemaUrl(), ...body, utopia: { ...body.utopia, [MARK]: { family: v.family, variant: hashOf([v, readFileSync(`catalog/families/${v.family}.template.json`, "utf8"), applied(loadTemplate(v.family), v).map((p) => readFileSync(`catalog/parts/${p}.json`, "utf8"))]) } } };
  return { file: `apps/${v.id}.utopia.json`, text: JSON.stringify(withNeeds(stamped as { utopia: object })) };
}

