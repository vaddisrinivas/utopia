// C4: remove from each app the permissions none of its ops uses (see neededPerms in src/utopia/package.ts).
// `npx tsx scripts/trim-perms.mts` prints before/after counts; `--write` rewrites apps/*.utopia.json. Only the permissions array changes, in the file's own spacing. Safe to run twice.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { neededPerms, type UtopiaPackage } from "../src/utopia/package";

const write = process.argv.includes("--write"), before: Record<string, number> = {}, after: Record<string, number> = {};
let changed = 0;
for (const file of readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort()) {
  const text = readFileSync(`apps/${file}`, "utf8"), pkg = JSON.parse(text) as UtopiaPackage, have = pkg.utopia.permissions ?? [], need = neededPerms(pkg);
  const keep = have.filter((x) => x === "flows" || need.has(x));
  have.forEach((x) => (before[x] = (before[x] ?? 0) + 1));
  keep.forEach((x) => (after[x] = (after[x] ?? 0) + 1));
  if (keep.length === have.length) continue;
  // the first "permissions" array, re-joined with its own separator and the whitespace inside its brackets
  const out = text.replace(/"permissions":(\s*)\[(\s*)([^\]]*?)(\s*)\]/, (_, sp: string, lead: string, body: string, tail: string) =>
    `"permissions":${sp}[${keep.length ? lead : ""}${keep.map((x) => JSON.stringify(x)).join(/",(\s*)"/.exec(body)?.[0].slice(1, -1) ?? ",")}${keep.length ? tail : ""}]`);
  const want = { ...pkg, utopia: { ...pkg.utopia, permissions: keep } };
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(want)) throw new Error(`can't rewrite permissions in ${file}`);
  if (write) writeFileSync(`apps/${file}`, out);
  changed++;
}
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const kinds = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
for (const k of kinds) console.log(`${k.padEnd(11)} ${String(before[k] ?? 0).padStart(4)} -> ${String(after[k] ?? 0).padStart(4)}`);
console.log(`${"total".padEnd(11)} ${String(sum(before)).padStart(4)} -> ${String(sum(after)).padStart(4)}`);
console.log(`${write ? "trimmed" : "would trim"} ${changed} apps`);
