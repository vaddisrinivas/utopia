// Record apps -> Workspace templates (ADR 0073, lane T2). Re-runnable, no hand edits:
//   npx tsx scripts/to-templates.mts            classify apps/*.utopia.json, cluster the plain record apps by the shape of their data,
//                                               write templates/workspace/<id>.utopia.json (one per cluster), templates/workspace/aliases.json
//                                               (every old app id -> template + options) and templates/workspace/index.json
//   npx tsx scripts/to-templates.mts --check    exit 1 when the files on disk are not what this script makes now (the test runs it)
//   npx tsx scripts/to-templates.mts --report   print the classification and clusters
// Old app files are never touched; the alias map is where an old id is marked as a template.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { build, expand, extract, genericOf, optionsOf, shapeDistance, shapeOf, templateId, templateName, viewsOf, whyNot, type Blueprint } from "@utopia/blocks/workspaceTemplate";

const OUT = "templates/workspace", argv = process.argv.slice(2), check = argv.includes("--check"), report = argv.includes("--report");
const SMALL_MERGE = 6; // a template of three apps or fewer joins a bigger one within this many kinds
const MERGE = 1; // a shape within this many kinds of a bigger cluster's joins it
const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort().map((f) => ({ id: f.replace(/\.utopia\.json$/, ""), app: JSON.parse(readFileSync(`apps/${f}`, "utf8")) as Record<string, unknown> }));

// T2b: an app with its own screens, several lists or real computed views is a real app, not a Workspace alias (ADR 0073 §7).
// The listed visuals (Plot, Ring, Stat, Progress, Countdown, Gradient, Avatar) are in nearly every generated record dashboard, so on their own they cannot tell a rich app
// from a plain one; they count when the app has more than the generated shape: >1 list, >3 screens or >=10 computed values, or sits >=0.7 Jaccard from Money + Food.
const RICH_COMPONENTS = ["Plot", "Ring", "Stat", "Progress", "Countdown", "Gradient", "Avatar"], RICH_JACCARD = 0.7, RICH_COMPUTED = 10, RICH_SCREENS = 3;
type J = Record<string, any>;
const setOf = (app: J) => new Set<string>(((app.messages as J[]) ?? []).flatMap((m) => ((m.createSurface?.components as J[]) ?? []).map((c) => String(c.component))));
const bar = new Set([...setOf(apps.find((a) => a.id === "money")!.app), ...setOf(apps.find((a) => a.id === "food")!.app)]);
const rich = (app: J): string => {
  const own = setOf(app), lists = Object.values<J>(app.utopia?.data?.schema?.properties ?? {}).filter((v) => v?.type === "array").length, shown = RICH_COMPONENTS.filter((c) => own.has(c));
  const computed = Object.keys(app.utopia?.data?.computed ?? {}).length, screens = ((app.messages as J[]) ?? []).length, inter = [...own].filter((c) => bar.has(c)).length, jac = inter / (own.size + bar.size - inter);
  if (jac >= RICH_JACCARD) return `rich: looks like Money and Food (${jac.toFixed(2)})`;
  if (!shown.length && computed < RICH_COMPUTED) return "";
  if (lists > 1) return `rich: ${lists} lists with ${shown.join(", ") || "computed views"}`;
  if (screens > RICH_SCREENS) return `rich: ${screens} screens with ${shown.join(", ") || "computed views"}`;
  if (computed >= RICH_COMPUTED) return `rich: ${computed} computed views`;
  return "";
};

const kept: Record<string, string> = {}, members: { id: string; bp: Blueprint }[] = [];
for (const { id, app } of apps) {
  let why = whyNot(app) || rich(app);
  if (!why) { try { const bp = extract(app); if (!bp.lists.length || bp.lists.some((l) => !l.fields.length || !l.title)) why = "no usable list"; else members.push({ id, bp }); } catch (e) { why = `not read: ${(e as Error).message}`; } }
  if (why) kept[id] = why;
}

// cluster by the shape of the primary list; small shapes join the nearest bigger one
const bySape = new Map<string, typeof members>();
for (const m of members) (bySape.get(shapeOf(m.bp)) ?? bySape.set(shapeOf(m.bp), []).get(shapeOf(m.bp))!).push(m);
const shapes = [...bySape].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
const templates: { shape: string; cluster: typeof members }[] = [];
for (const [shape, ms] of shapes) {
  const near = templates.map((t) => ({ t, d: shapeDistance(t.shape, shape) })).filter((x) => x.d <= MERGE).sort((a, b) => a.d - b.d)[0];
  if (near) near.t.cluster.push(...ms); else templates.push({ shape, cluster: [...ms] });
}

// a template left with a few members joins the nearest big one: its own fields ride along as options
const BIG = templates.filter((t) => t.cluster.length > 3);
for (const t of [...templates].filter((t) => t.cluster.length <= 3)) {
  const near = BIG.map((b) => ({ b, d: shapeDistance(b.shape, t.shape) })).filter((x) => x.d <= SMALL_MERGE).sort((a, b) => a.d - b.d || b.b.cluster.length - a.b.cluster.length)[0];
  if (near) { near.b.cluster.push(...t.cluster); templates.splice(templates.indexOf(t), 1); }
}

// a template people could already pick stays, however few apps still have its shape
for (const shape of ["select,text,text,title", "date,number,text,text,text,title", "select,select,title", "date,number,select,title", "date,title"]) {
  if (templates.some((t) => t.shape === shape)) continue;
  for (const t of templates) t.cluster = t.cluster.filter((m) => shapeOf(m.bp) !== shape);
  templates.push({ shape, cluster: bySape.get(shape) ?? [] });
}

const files = new Map<string, string>();
const json = (v: unknown) => JSON.stringify(v, null, 1) + "\n";
const aliases: Record<string, unknown> = {}, index: unknown[] = [];
for (const t of templates) {
  const tid = templateId(t.shape), name = templateName(t.shape);
  const generic = genericOf(t.shape, tid, name, `A Notion-style database (${name.slice(9)}) with ${[...new Set(viewsOf(genericOf(t.shape, tid, name, "").lists[0]).map((v) => v.title))].join(", ")} views, a form to add and edit, and the same saved rows as the apps it replaces.`);
  files.set(`${OUT}/${tid}.utopia.json`, json(build(generic)));
  const sorted = t.cluster.sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const m of sorted) aliases[m.id] = { template: tid, options: optionsOf(generic, m.bp) };
  index.push({ id: tid, name, shape: t.shape, members: sorted.map((m) => m.id) });
  void expand;
}
files.set(`${OUT}/aliases.json`, "{\n" + Object.entries(aliases).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n}\n");
files.set(`${OUT}/index.json`, json({ templates: index, kept }));

if (report) {
  console.log(`apps ${apps.length}, record ${members.length}, kept as apps ${Object.keys(kept).length}, shapes ${bySape.size}, templates ${templates.length}`);
  for (const t of templates.sort((a, b) => b.cluster.length - a.cluster.length)) console.log(`${t.cluster.length}\t${templateId(t.shape)}`);
  console.log(Object.entries(kept).map(([k, v]) => `${k}: ${v}`).join("\n"));
}
if (check) {
  const stale = [...files].filter(([f, t]) => !existsSync(f) || readFileSync(f, "utf8") !== t).map(([f]) => f);
  const extra = existsSync(OUT) ? readdirSync(OUT).filter((f) => !files.has(`${OUT}/${f}`)) : [];
  if (stale.length || extra.length) { console.log(`not what the script makes: ${[...stale, ...extra].slice(0, 10).join(", ")}`); process.exit(1); }
  console.log("templates are current");
} else if (!report) {
  mkdirSync(OUT, { recursive: true });
  for (const f of existsSync(OUT) ? readdirSync(OUT) : []) if (!files.has(`${OUT}/${f}`)) { if (!/^ws-.*\.utopia\.json$/.test(f)) throw new Error(`${OUT}/${f} is not made by this script; move it away first`); rmSync(`${OUT}/${f}`); } // an older run's template
  for (const [f, t] of files) writeFileSync(f, t);
  console.log(`${members.length} record apps -> ${templates.length} templates; ${Object.keys(kept).length} kept as apps`);
}
