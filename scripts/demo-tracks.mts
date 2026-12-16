// Demo tracks for the family apps (ADR 0077 §5): apps/demos/<id>.demo.json for every variant app that has none. Deterministic, no AI.
//   npx tsx scripts/demo-tracks.mts [--check]   writes the missing tracks; --check fails when one is missing or out of date (CI)
// Each track is autoTrack(app) (open every screen, add a sample row, press the main buttons) with the app's own words around it and a closing caption: the player then asks keep or start fresh.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { autoTrack } from "../packages/runtime/demoData";
import { catalogApps } from "./lib/catalog";
import { variantFiles, type Variant } from "./lib/familygen.mts";

export const END = "That is the tour. Keep the sample data, or start fresh.";
/** The app's track: its description first, each sample row named by the app's own item word, its tip, then the closing caption. */
export function trackOf(pkg: Parameters<typeof autoTrack>[0], v: Variant) {
  const t = autoTrack(pkg), at = t.steps.findIndex((s) => s.do === "set");
  const steps = [{ do: "caption", text: `${v.name}: ${v.desc}`.slice(0, 200) }, ...t.steps.slice(1)];
  if (at > 0) steps.splice(at, 0, { do: "caption", text: `Add ${/^[aeiou]/i.test(v.item) ? "an" : "a"} ${v.item}: it shows up in the list.` });
  if (v.tip) steps.push({ do: "caption", text: v.tip });
  steps.push({ do: "caption", text: END, ms: 3000 });
  return { version: 1, title: `${v.name} tour`.slice(0, 80), steps };
}
const apps = new Map(catalogApps(["apps"]).map((p) => [p.utopia.id, p]));
const check = process.argv.includes("--check"), stale: string[] = [];
let made = 0, had = 0;
for (const f of variantFiles()) {
  const v = JSON.parse(readFileSync(f.file, "utf8")) as Variant, pkg = apps.get(v.id), out = `apps/demos/${v.id}.demo.json`;
  if (!pkg) continue;
  const text = `${JSON.stringify(trackOf(pkg, v), null, 1)}\n`;
  if (existsSync(out)) { if (readFileSync(out, "utf8").includes('"seed"') || !readFileSync(out, "utf8").includes(END)) { had++; continue; } if (readFileSync(out, "utf8") === text) { had++; continue; } }
  if (check) stale.push(v.id); else writeFileSync(out, text);
  made++;
}
console.log(`${check ? "stale" : "written"}: ${made}, kept: ${had}`);
if (stale.length) { console.error(`run: npx tsx scripts/demo-tracks.mts (${stale.join(", ")})`); process.exit(1); }
