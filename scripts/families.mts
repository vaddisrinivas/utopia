// The catalog by family, and the family templates that make apps (catalog/families/README.md).
//   npx tsx scripts/families.mts            families and counts
//   npx tsx scripts/families.mts --pairs    near-duplicate pairs: the same list fields (Jaccard 0.8 or more) or very close names, by family
//   npx tsx scripts/families.mts --generate [--only=id,id]   catalog/variants/<family>/<id>.json + the family's template → apps/<id>.utopia.json
//   npx tsx scripts/families.mts --check    every generated app is what its variant and template make now; nothing hand-made is touched (CI)
//   npx tsx scripts/families.mts --report   writes catalog/families/coverage.md: per family, the rivals' features the template wires, and what it does not
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { FAMILIES, OTHER, byFamily } from "@utopia/device/families";
import { catalogApps } from "./lib/catalog";
import { applied, build, covered, loadTemplate, MARK, matrix, provided, variantFiles, type Variant } from "./lib/familygen.mts";

const argv = process.argv.slice(2), flag = (f: string) => argv.includes(f), opt = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1]?.split(",");
const readVariant = (f: { file: string }) => JSON.parse(readFileSync(f.file, "utf8")) as Variant;

/** The lists and fields of a saved app: what its users' data is made of. */
const shapeOf = (app: { utopia?: { data?: { schema?: { properties?: Record<string, { items?: { properties?: Record<string, unknown> } }> } } } }) =>
  Object.fromEntries(Object.entries(app.utopia?.data?.schema?.properties ?? {}).map(([k, v]) => [k, Object.keys(v?.items?.properties ?? {})]));
/** Saved data survives when every list and field an older file had is still there. */
const keepsData = (old: ReturnType<typeof shapeOf>, now: ReturnType<typeof shapeOf>) => Object.entries(old).every(([l, fs]) => !!now[l] && fs.every((f) => now[l].includes(f)));
const presetBases = () => new Set(existsSync("apps/presets") ? readdirSync("apps/presets").map((f) => JSON.parse(readFileSync(`apps/presets/${f}`, "utf8")).extends as string) : []);

function generate(write: boolean): number {
  const only = opt("only"), bases = presetBases(), bad: string[] = [];
  let n = 0;
  for (const f of variantFiles().filter((x) => !only || only.includes(x.id))) {
    const v = readVariant(f);
    if (v.id !== f.id || v.family !== f.family) { bad.push(`${f.file}: the file name and its id or family differ`); continue; }
    let out: ReturnType<typeof build>;
    try { out = build(v); } catch (e) { bad.push((e as Error).message); continue; }
    const had = existsSync(out.file) ? JSON.parse(readFileSync(out.file, "utf8")) : null;
    if (had && !had.utopia?.[MARK]) {
      // an app people may have changed by hand, or an older one: replaced only when the variant says so, it is no preset's base, and every list and field it had is still there
      if (!v.replaces?.includes(v.id)) { bad.push(`${v.id}: ${out.file} was not made by this script and the variant does not name it in "replaces"`); continue; }
      if (bases.has(v.id)) { bad.push(`${v.id}: presets extend it`); continue; }
      if (!keepsData(shapeOf(had), shapeOf(JSON.parse(out.text)))) { bad.push(`${v.id}: the new app would drop a list or field of the old one`); continue; }
    }
    const same = had && JSON.stringify(had) === out.text;
    if (write && !same) writeFileSync(out.file, out.text);
    else if (!write && !same) bad.push(`${v.id}: ${out.file} is not what the template makes (run: npx tsx scripts/families.mts --generate)`);
    n++;
  }
  if (bad.length) { console.error(bad.join("\n")); process.exitCode = 1; }
  console.log(`${write ? "generated" : "checked"} ${n} apps`);
  return n;
}

export const COVERAGE = "catalog/families/coverage.md";
/** The parts a family is made of; care, turns and the like are whole app files and have none. */
const partsOf = (family: string): string[] => (existsSync(`catalog/families/${family}.template.json`) ? loadTemplate(family).parts : undefined) ?? [];
/** Per family: what the template wires (every part it lists), and what its apps wire on average. */
export function report() {
  const rows: string[] = [], low: string[] = [];
  let all = 0, allC = 0, allApps = 0;
  const floorFile = "catalog/families/coverage.floor.json", floor: Record<string, { template: number; apps: number; bestApp: number }> = existsSync(floorFile) ? JSON.parse(readFileSync(floorFile, "utf8")) : {};
  const variants = variantFiles().map((f) => ({ f, v: readVariant(f) }));
  for (const fam of FAMILIES.filter((x) => x.id !== "3d")) {
    const m = matrix(fam.id), wired = partsOf(fam.id);
    const buildable = m.features.filter((x) => x.status !== "gap");
    const tpl = wired.length ? covered(m, provided(wired)) : [];
    const mine = variants.filter((x) => x.v.family === fam.id);
    const counts = mine.map(({ v }) => covered(m, provided(applied(loadTemplate(fam.id), v))).length), per = counts.map((c) => c / buildable.length);
    const avg = per.length ? per.reduce((a, b) => a + b, 0) / per.length : 0, best = per.length ? Math.max(...per) : 0;
    all += buildable.length; allC += tpl.length; allApps += mine.length;
    // the floor only goes up: a template or an app that wires fewer features than before fails test/familyFeatures.test.ts
    floor[fam.id] = { template: Math.max(floor[fam.id]?.template ?? 0, tpl.length), apps: Math.max(floor[fam.id]?.apps ?? 0, mine.length), bestApp: Math.max(floor[fam.id]?.bestApp ?? 0, ...counts, 0) };
    rows.push(`| ${fam.label} (\`${fam.id}\`) | ${m.features.length} | ${buildable.length} | ${tpl.length} | ${buildable.length ? Math.round((100 * tpl.length) / buildable.length) : 0}% | ${mine.length} | ${Math.round(100 * best)}% | ${Math.round(100 * avg)}% |`);
    const miss = buildable.filter((x) => !tpl.includes(x));
    low.push(`### ${fam.label} (\`${fam.id}\`): ${tpl.length} of ${buildable.length}\n\n${miss.length ? miss.map((x) => `- ${x.n}. ${x.name} (${x.status}): ${(x.uses ?? []).filter((u) => !provided(wired).has(u)).join(", ")}`).join("\n") : "Every feature that can be built is wired."}\n`);
  }
  const text = `# Family coverage

Written by \`npx tsx scripts/families.mts --report\`. Do not edit. \`test/familyFeatures.test.ts\` holds each family's template coverage at or above \`catalog/families/coverage.floor.json\`; a part that is dropped or a template that loses one fails it.

**What a mark means.** A feature counts as wired when every part it \`uses\` in its \`<family>.features.json\` row is provided by a part the family's template lists (\`provides\` in \`catalog/parts/<part>.json\`) or by the shell for any app that declares a list. Features marked \`gap\` need new platform capabilities and are left out of the base. **Template** is the share of buildable features the template can switch on; **best app** and **average app** are the share an app actually carries, given its fields (a part whose fields the app lacks is left out; photo, place, scan and person parts are taken by name).

| Family | Features | Buildable | Template wires | Template | Apps | Best app | Average app |
|---|---|---|---|---|---|---|---|
${rows.join("\n")}
| **All** | | ${all} | ${allC} | ${all ? Math.round((100 * allC) / all) : 0}% | ${allApps} | | |

## What each template does not wire yet

${low.join("\n")}`;
  writeFileSync(COVERAGE, text);
  writeFileSync(floorFile, JSON.stringify(floor, null, 1) + "\n");
  console.log(`wrote ${COVERAGE}: template ${allC} of ${all} buildable features, ${allApps} apps`);
}

if (flag("--generate")) generate(true);
else if (flag("--check")) generate(false);
else if (flag("--report")) report();
else {
  const apps = catalogApps();
  const groups = byFamily(apps);
  console.log("| family | apps | examples |\n|---|---|---|");
  for (const { family, apps: a } of groups) console.log(`| ${family.label} | ${a.length} | ${a.slice(0, 4).map((x) => x.utopia.id).join(", ")} |`);
  console.log(`\n${apps.length} apps in ${groups.filter((g) => g.family !== OTHER).length} of ${FAMILIES.length} families; ${groups.find((g) => g.family === OTHER)?.apps.length ?? 0} in "${OTHER.label}".`);

  if (flag("--pairs")) {
    const feats = (p: (typeof apps)[number]) => new Set(Object.entries(p.utopia.lists ?? {}).flatMap(([l, f]) => Object.entries(f as object).map(([k, t]) => `${l}.${k}:${t}`)));
    const F = apps.map((p) => ({ id: p.utopia.id, s: feats(p) })).filter((x) => x.s.size >= 3);
    const jac = (a: Set<string>, b: Set<string>) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i); };
    console.log("\n| similarity | app | app |\n|---|---|---|");
    for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) { const s = jac(F[i].s, F[j].s); if (s >= 0.8) console.log(`| ${s.toFixed(2)} | ${F[i].id} | ${F[j].id} |`); }
  }
}
