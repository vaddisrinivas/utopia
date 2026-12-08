// One-off (C3): declare `utopia.lists` in apps/ where every starting item agrees on every field's type.
// `npx tsx scripts/infer-lists.mts` prints what it would do; `--write` writes the files back in their own style.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { initialData, lint, typeOf, type Shape, type UtopiaPackage } from "../src/utopia/package";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** The shape all items agree on, or why there is none. "" fits any string type; a field mixing links and pictures is a url. */
function infer(items: unknown[]): Shape | string {
  if (!items.length) return "starts empty";
  if (!items.every(isObj)) return "isn't a list of objects";
  const seen: Record<string, Set<string>> = {};
  for (const item of items) for (const [f, v] of Object.entries(item)) {
    if (f === "id" || f === "at") continue;
    const t = v === "" ? "" : typeOf(v);
    if (t === undefined) return `a field holds ${Array.isArray(v) ? "a list" : v === null ? "null" : "an object"}`;
    if (t === "text" && /^\d{4}-\d{2}-\d/.test(v as string)) return "a date doesn't parse"; // "2026-12-010": a date field with a broken seed, not text
    (seen[f] ??= new Set()).add(t);
  }
  const shape: Shape = {};
  for (const [f, ts] of Object.entries(seen)) {
    ts.delete("");
    if (ts.has("image") && ts.has("url")) ts.delete("image");
    if (ts.size > 1) return `a field mixes ${[...ts].sort().join(" and ")}`;
    if (!ts.size) return "a field is always empty";
    shape[f] = [...ts][0] as Shape[string];
  }
  return shape;
}

// Each file is written as it was read: compact, or one-space indent (the hand-made apps).
const styles = [(v: unknown) => JSON.stringify(v), (v: unknown) => JSON.stringify(v, null, 1)];

const write = process.argv.includes("--write"), why: Record<string, string[]> = {}, apps: Record<string, number> = {};
let lists = 0, changed = 0;
const count = (o: Record<string, number>, k: string) => void (o[k] = (o[k] ?? 0) + 1);
for (const file of readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort()) {
  const text = readFileSync(`apps/${file}`, "utf8"), pkg = JSON.parse(text) as UtopiaPackage, nl = text.endsWith("\n") ? "\n" : "";
  if (pkg.utopia.lists) { count(apps, "already declares lists"); continue; }
  const found: Record<string, Shape> = {};
  for (const [key, v] of Object.entries(initialData(pkg))) {
    if (!Array.isArray(v)) continue;
    const shape = infer(v);
    if (typeof shape === "string") (why[shape] ??= []).push(`${pkg.utopia.id}/${key}`);
    else found[key] = shape;
  }
  if (!Object.keys(found).length) { count(apps, "no list with one clear shape"); continue; }
  const style = styles.find((s) => s(pkg) + nl === text);
  if (!style) { count(apps, "written in a style this can't reproduce"); continue; }
  pkg.utopia.lists = found;
  const off = lint(pkg).filter((w) => w.startsWith("lists "));
  if (off.length) throw new Error(`${file}: ${off.join("; ")}`); // inferred from these very items, so they must fit
  lists += Object.keys(found).length;
  changed++;
  if (write) writeFileSync(`apps/${file}`, style(pkg) + nl);
}
console.log(`${write ? "declared" : "would declare"} ${lists} lists in ${changed} apps`);
console.log("apps left as they are:", apps);
console.log("lists left out:", Object.fromEntries(Object.entries(why).map(([k, w]) => [k, `${w.length}: ${w.join(", ")}`])));
