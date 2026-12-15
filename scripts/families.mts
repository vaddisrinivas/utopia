// The catalog by family, and the near-duplicate pairs still worth a look. Prints markdown (the table for docs/roadmap/reports/P4-U1.md).
//   npx tsx scripts/families.mts            families and counts
//   npx tsx scripts/families.mts --pairs    near-duplicate pairs: the same list fields (Jaccard 0.8 or more) or very close names, by family
import { FAMILIES, OTHER, byFamily } from "../packages/device/families";
import { catalogApps } from "./lib/catalog";

const apps = catalogApps();
const groups = byFamily(apps);
console.log("| family | apps | examples |\n|---|---|---|");
for (const { family, apps: a } of groups) console.log(`| ${family.label} | ${a.length} | ${a.slice(0, 4).map((x) => x.utopia.id).join(", ")} |`);
console.log(`\n${apps.length} apps in ${groups.filter((g) => g.family !== OTHER).length} of ${FAMILIES.length} families; ${groups.find((g) => g.family === OTHER)?.apps.length ?? 0} in "${OTHER.label}".`);

if (process.argv.includes("--pairs")) {
  const feats = (p: (typeof apps)[number]) => new Set(Object.entries(p.utopia.lists ?? {}).flatMap(([l, f]) => Object.entries(f as object).map(([k, t]) => `${l}.${k}:${t}`)));
  const F = apps.map((p) => ({ id: p.utopia.id, s: feats(p) })).filter((x) => x.s.size >= 3);
  const jac = (a: Set<string>, b: Set<string>) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i); };
  console.log("\n| similarity | app | app |\n|---|---|---|");
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) { const s = jac(F[i].s, F[j].s); if (s >= 0.8) console.log(`| ${s.toFixed(2)} | ${F[i].id} | ${F[j].id} |`); }
}
