// C4: remove from each app the permissions none of its ops uses (see neededPerms in packages/runtime/package.ts).
// `npx tsx scripts/trim-perms.mts` prints before/after counts; `--write` rewrites apps/*.utopia.json (spec 2). Only the permissions change, in the file's own style. Safe to run twice.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { neededPerms, type UtopiaPackage } from "../packages/runtime/package";
import { v1to2, v2to1 } from "../packages/spec/src/v1to2";
import { styled } from "./lib/style";

const write = process.argv.includes("--write"), before: Record<string, number> = {}, after: Record<string, number> = {};
let changed = 0;
for (const file of readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort()) {
  const text = readFileSync(`apps/${file}`, "utf8"), was = JSON.parse(text), pkg = v2to1(was) as unknown as UtopiaPackage, have = pkg.utopia.permissions ?? [], need = neededPerms(pkg);
  const keep = have.filter((x) => x === "flows" || need.has(x));
  have.forEach((x) => (before[x] = (before[x] ?? 0) + 1));
  keep.forEach((x) => (after[x] = (after[x] ?? 0) + 1));
  if (keep.length === have.length) continue;
  const next = v1to2({ ...pkg, utopia: { ...pkg.utopia, permissions: keep } } as never);
  if (write) writeFileSync(`apps/${file}`, styled(text, was, next));
  changed++;
}
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const kinds = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
for (const k of kinds) console.log(`${k.padEnd(11)} ${String(before[k] ?? 0).padStart(4)} -> ${String(after[k] ?? 0).padStart(4)}`);
console.log(`${"total".padEnd(11)} ${String(sum(before)).padStart(4)} -> ${String(sum(after)).padStart(4)}`);
console.log(`${write ? "trimmed" : "would trim"} ${changed} apps`);
