// One-shot, deterministic: rewrite every v1 app file in the repo as spec 2 (ADR 0037), using the converter in
// packages/spec/src/v1to2.ts. Each file is converted, converted back and compared before anything is written,
// so a file the converter cannot carry exactly is left alone and reported. Rerunning changes nothing.
//   npx tsx scripts/spec-migrate.mts [--write] [files…]     default: every tracked *.utopia.json
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { majorOf, v1to2, v2to1 } from "../packages/spec/src/v1to2";
import { styled } from "./lib/style";

const args = process.argv.slice(2), write = args.includes("--write"), named = args.filter((a) => !a.startsWith("--"));
const files = named.length ? named : execFileSync("git", ["ls-files", "*.utopia.json"], { encoding: "utf8" }).split("\n").filter(Boolean);
let done = 0, already = 0;
const skipped: string[] = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  let app: unknown;
  try { app = JSON.parse(text); } catch { skipped.push(`${f}: not JSON (kept: a test of bad input?)`); continue; }
  if (!app || typeof app !== "object" || Array.isArray(app)) { skipped.push(`${f}: not an app object`); continue; }
  if (majorOf(app) === "2") { already++; continue; }
  if (majorOf(app) !== "1") { skipped.push(`${f}: spec ${majorOf(app)}`); continue; }
  const next = v1to2(app as never);
  if (!isDeepStrictEqual(v2to1(next as never), app)) { skipped.push(`${f}: does not round-trip`); continue; }
  if (write) writeFileSync(f, styled(text, app, next));
  done++;
}
console.log(`${write ? "converted" : "would convert"} ${done}, already spec 2: ${already}, skipped ${skipped.length}`);
for (const s of skipped) console.log(`  ${s}`);
