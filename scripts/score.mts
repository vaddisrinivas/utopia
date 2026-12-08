// Quality score, 0 to 100, from what a script can see in an app file: tsx scripts/score.mts [--list]
// The report shows the distribution, the top and bottom 20, the starters, and the commonest gaps. publish.mts writes the score into the index, never into the app.
// Weights (sum 100). Each signal is all-or-nothing, so a missing one is a plain thing to fix:
//   widget 15 · sample data 15 · lint-clean 14 · empty state 10 · shares/uses 10 · more than one screen 10 · icon contrast 10 · no unused permission 8 · category 8
// Sample data: a list starts with items, and every item fits its list shape. Empty state: text or visibility that reacts to a list being empty (or its length).
// An app with no list can't have sample data or an empty state, so it misses both. Flagship coverage (docs/research/flagship.md) is a column only, not part of the score.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { categoryOf, initialData, lint, neededPerms, shapeOf, surfaces, type UtopiaPackage } from "../src/utopia/package";

// theme.ts asks react-native for the device's scheme when it loads; here only its palettes matter, so it gets a stand-in (vitest aliases it already).
if (!process.env.VITEST) { const require = createRequire(import.meta.url); require.cache[require.resolve("react-native")] = { exports: { Appearance: { getColorScheme: () => null }, Platform: { OS: "node" } }, loaded: true } as NodeJS.Module; }
const { contrast, palettes, readable } = await import("../src/renderer/theme");

export const WEIGHTS = { widget: 15, sampleData: 15, lintClean: 14, emptyState: 10, linked: 10, screens: 10, iconContrast: 10, perms: 8, category: 8 } as const;
export type Signal = keyof typeof WEIGHTS;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const full = (c: string) => (c.length < 7 ? `#${[...c.slice(1, 4)].map((d) => d + d).join("")}` : c.slice(0, 7)); // #rgb → #rrggbb, alpha ignored

/** Whether a component shows something when a list is empty: a condition on isEmpty/length of a list (or a value computed from one), with text or visibility to match. */
function emptyState(p: UtopiaPackage): boolean {
  const data = initialData(p), lists = new Set(Object.keys(data).filter((k) => Array.isArray(data[k])));
  if (!lists.size) return false;
  const root = (path: string) => path.split("/")[1] ?? "";
  const computed = isObj(p.utopia.computed) ? p.utopia.computed : {};
  const derived = new Set(Object.entries(computed).filter(([, v]) => [...lists].some((l) => JSON.stringify(v).includes(`"/${l}`))).map(([k]) => root(k)));
  const ofList = (path: unknown) => typeof path === "string" && path.startsWith("/") && (lists.has(root(path)) || derived.has(root(path)));
  const watches = (v: unknown): boolean => Array.isArray(v) ? v.some(watches) : !isObj(v) ? false
    : (typeof v["@call"] === "string" && ["isEmpty", "length", "count"].includes(v["@call"]) && isObj(v.args) && isObj(v.args.value) && ofList(v.args.value["@path"])) || Object.values(v).some(watches);
  const words = (v: unknown): boolean => Array.isArray(v) ? v.some(words) : isObj(v) ? Object.entries(v).some(([k, x]) => (k === "then" || k === "else") && typeof x === "string" && x.length > 2 || words(x)) : false;
  return (p.messages as unknown[]).some((m) => Object.values(m as object).some((s) => isObj(s) && Array.isArray(s.components) && (s.components as unknown[]).some((c) => isObj(c) && c.component !== "List" && c.component !== "Button" && watches(c) && (c.visible !== undefined || words(c)))));
}

/** The score and the signals that came up short. */
export function score(p: UtopiaPackage): { score: number; missing: Signal[] } {
  const w = lint(p), data = initialData(p), color = p.utopia.color;
  const listKeys = Object.keys(data).filter((k) => Array.isArray(data[k]));
  const ok: Record<Signal, boolean> = {
    widget: !!p.utopia.widget?.length,
    sampleData: listKeys.some((k) => (data[k] as unknown[]).length > 0 && shapeOf(p, k) !== undefined) && !w.some((x) => x.startsWith("lists ")),
    lintClean: w.length === 0,
    emptyState: emptyState(p),
    linked: !!(p.utopia.shares?.length || p.utopia.uses?.length),
    screens: surfaces(p).length > 1,
    iconContrast: typeof color === "string" && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color) && Object.values(palettes).every((pal) => contrast(full(readable(color, pal.surface)), pal.surface) >= 3),
    perms: (p.utopia.permissions ?? []).every((x) => x === "flows" || neededPerms(p).has(x)),
    category: categoryOf(p) !== "Other",
  };
  const keys = Object.keys(WEIGHTS) as Signal[];
  return { score: keys.reduce((n, k) => n + (ok[k] ? WEIGHTS[k] : 0), 0), missing: keys.filter((k) => !ok[k]) };
}

if (process.argv[1]?.endsWith("score.mts")) {
  const flagship = new Map<string, string>(); // app id → coverage, from the research table
  const doc = existsSync("docs/research/flagship.md") ? readFileSync("docs/research/flagship.md", "utf8") : "";
  for (const m of doc.matchAll(/^\| [^|]+ \| [^|]+ \| apps\/([^|]+)\.utopia\.json \| (\d+%)/gm)) flagship.set(m[1], m[2]);
  const starters = new Set([...readFileSync("src/utopia/starters.ts", "utf8").matchAll(/apps\/([\w-]+)\.utopia\.json/g)].map((m) => m[1]));
  const rows = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort().map((f) => {
    const p = JSON.parse(readFileSync(`apps/${f}`, "utf8")) as UtopiaPackage;
    return { id: p.utopia.id, ...score(p) };
  });
  const line = (r: (typeof rows)[number]) => `  ${String(r.score).padStart(3)}  ${r.id}${flagship.has(r.id) ? `  [flagship ${flagship.get(r.id)}]` : ""}  ${r.missing.length ? `missing: ${r.missing.join(", ")}` : "complete"}`;
  const byScore = [...rows].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const mean = rows.reduce((n, r) => n + r.score, 0) / rows.length;
  console.log(`${rows.length} apps, mean ${mean.toFixed(1)}`);
  console.log("distribution (buckets of 10; 100 has its own):");
  for (let lo = 100; lo >= 0; lo -= 10) {
    const n = rows.filter((r) => (lo === 100 ? r.score === 100 : r.score >= lo && r.score < lo + 10)).length;
    console.log(`  ${lo === 100 ? "100   " : `${String(lo).padStart(2)}-${lo + 9}`}  ${String(n).padStart(4)}  ${"#".repeat(Math.round(n / 8))}`);
  }
  console.log("\ntop 20:"); byScore.slice(0, 20).forEach((r) => console.log(line(r)));
  console.log("\nbottom 20:"); byScore.slice(-20).reverse().forEach((r) => console.log(line(r)));
  console.log("\nstarters:"); byScore.filter((r) => starters.has(r.id)).forEach((r) => console.log(line(r)));
  const gaps = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, rows.filter((r) => r.missing.includes(k as Signal)).length]));
  console.log("\nmissing signals, commonest first (weight):");
  Object.entries(gaps).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`  ${String(n).padStart(4)}  ${k} (${WEIGHTS[k as Signal]})`));
  const fifty = byScore.filter((r) => flagship.has(r.id));
  if (fifty.length) {
    console.log(`\nflagship fifty (${fifty.length} found); coverage is a column only, not part of the score:`);
    if (process.argv.includes("--list")) fifty.forEach((r) => console.log(line(r)));
    else console.log(`  mean score ${(fifty.reduce((n, r) => n + r.score, 0) / fifty.length).toFixed(1)}; add --list for each`);
  }
}
