// Hash parity between apps/ here and the apps repo's apps/ (publish output, ADR 0096): read-only on both sides.
// Usage: tsx scripts/apps-parity.mts [hereApps] [thereApps] [--check]   (defaults: ./apps and ../utopia-apps/apps)
// Prints: same, differ, only-here, only-there. --check exits 1 unless all but `same` are 0.
// publish.mts runs on import and writes, so this stays a separate read-only walk over the same layout.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

export type Parity = { same: number; differ: number; onlyHere: string[]; onlyThere: string[] };

/** What publishing changes in an app file (it signs it and leaves the tests out) is not a difference between the two copies. */
const content = (name: string, body: Buffer): Buffer | string => {
  if (!name.endsWith(".utopia.json")) return body;
  try { const { signature: _s, tests: _t, ...app } = JSON.parse(body.toString()) as Record<string, unknown>; return JSON.stringify(app); } catch { return body; }
};

/** Relative path -> sha256 of every file under `dir` (recursive); empty if `dir` is missing. */
const hashes = (dir: string): Map<string, string> => {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(relative(dir, p), createHash("sha256").update(content(name, readFileSync(p))).digest("hex"));
    }
  };
  try { walk(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  return out;
};

/** Compare two apps folders file by file. Pure over the two directories; writes nothing. */
export const parity = (here: string, there: string): Parity => {
  const a = hashes(resolve(here)), b = hashes(resolve(there));
  const r: Parity = { same: 0, differ: 0, onlyHere: [], onlyThere: [] };
  for (const [f, h] of a) {
    if (!b.has(f)) r.onlyHere.push(f);
    else if (b.get(f) === h) r.same++;
    else r.differ++;
  }
  for (const f of b.keys()) if (!a.has(f)) r.onlyThere.push(f);
  r.onlyHere.sort(); r.onlyThere.sort();
  return r;
};

if (process.argv[1]?.endsWith("apps-parity.mts")) {
  const args = process.argv.slice(2), check = args.includes("--check");
  const [here = "apps", there = "../utopia-apps/apps"] = args.filter((a) => !a.startsWith("--"));
  const r = parity(here, there);
  console.log(`same ${r.same}, differ ${r.differ}, only-here ${r.onlyHere.length}, only-there ${r.onlyThere.length}`);
  for (const f of r.onlyHere) console.log(`only-here ${f}`);
  for (const f of r.onlyThere) console.log(`only-there ${f}`);
  if (check && (r.differ || r.onlyHere.length || r.onlyThere.length)) process.exitCode = 1;
}
