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

type Part = { id: string; component: string; text?: unknown; action?: unknown };
/** Read by code though no screen names it: the first screen's Stats are the app's home widget (packages/device/home.ts), a tip's words go into its Workspace template (packages/blocks/workspaceTemplate.ts), and a button without a place is what its action is left with (the check of unused actions). */
const READ = (c: Part) => c.component === "Stat" || !!c.action || (c.id === "tip" && typeof c.text === "string");
/** `app` without the components nothing can show: not reached from a screen's root, nor from an id named anywhere outside the components (actions, keys, contributes…). Any string that is an id counts as
 *  a way there, so a doubt keeps it. An app a preset extends stays whole: a preset's patch counts positions. Changes `app`. */
export function shownOnly<T extends object>(app: T): T {
  const p = app as unknown as { utopia: { id: string }; messages: { createSurface?: { components?: Part[] } }[] }, screens = p.messages.flatMap((m) => m.createSurface ?? []), all = screens.flatMap((s) => s.components ?? []);
  if (["apps/presets", "apps/retired/presets"].some((d) => existsSync(d) && readdirSync(d).some((f) => JSON.parse(readFileSync(`${d}/${f}`, "utf8")).extends === p.utopia.id))) return app;
  const by = Map.groupBy(all, (c) => c.id), seen = new Set<string>();
  const walk = (x: unknown): void => { if (typeof x === "string") reach(x); else if (x && typeof x === "object") Object.values(x).forEach(walk); };
  const reach = (id: string) => { if (by.has(id) && !seen.has(id)) { seen.add(id); by.get(id)!.forEach(({ id: _, ...c }) => walk(c)); } };
  reach("root"); all.filter(READ).forEach((c) => reach(c.id));
  walk({ ...p, messages: p.messages.map((m) => ({ ...m, createSurface: { ...m.createSurface, components: undefined } })) });
  for (const s of screens) if (s.components) s.components = s.components.filter((c) => seen.has(c.id));
  return app;
}

export const MARK = "x-utopia-generated";
/** The spec 2 file for a variant, with the marker that says a script made it. */
export function build(v: Variant): { file: string; text: string } {
  const pkg = shownOnly(compose(v)) as unknown as UtopiaPackage;
  const seeds = rowLists(pkg); if (seeds.length) pkg.utopia.sample = [...(pkg.utopia.sample ?? []), ...seeds]; // a family template's starting rows are sample data (ADR 0089)
  listNeeds(pkg);
  const problems = [...check(pkg, false, true), ...lint(pkg)];
  if (problems.length) throw new Error(`${v.id}: ${problems.slice(0, 3).join("; ")}`);
  const body = v1to2(pkg as never) as { utopia: Record<string, unknown> };
  const stamped = { $schema: schemaUrl(), ...body, utopia: { ...body.utopia, [MARK]: { family: v.family, variant: hashOf([v, readFileSync(`catalog/families/${v.family}.template.json`, "utf8"), applied(loadTemplate(v.family), v).map((p) => readFileSync(`catalog/parts/${p}.json`, "utf8"))]) } } };
  return { file: `apps/${v.id}.utopia.json`, text: JSON.stringify(withNeeds(stamped as { utopia: object })) };
}

