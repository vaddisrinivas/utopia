// Silent-regression scan (CONV1, ADR 0089): every app at the commit before the spec conversion vs the file now, compared on what carries behaviour.
//   tsx scripts/spec-regress.mts [--base 8ebb2e4a9^] [--out FILE.json]
// Generic acceptance gate for converting or regenerating ANY app (not only the 21 with parity recordings): a clean app has no entry.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { appFiles, compile } from "./lib/catalog";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const base = process.argv.includes("--base") ? process.argv[process.argv.indexOf("--base") + 1] : "8ebb2e4a9^";
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "docs/roadmap/reports/CONV1-regress.json";
const canon = (x: J): J => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const same = (a: J, b: J) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));
const dm = (p: J) => p.messages?.[0]?.createSurface?.dataModel ?? {};
/** the behaviour-bearing parts of a spec-1 app, by name */
const parts = (p: J) => ({ permissions: [...(p.utopia.permissions ?? [])].sort(), schedule: p.utopia.schedule, settings: p.utopia.settings, keys: p.utopia.keys, lists: p.utopia.lists, shares: p.utopia.shares, hosts: p.utopia.hosts });
export type Finding = { app: string; kinds: string[]; actionsMissing: string[]; actionsChanged: string[]; computedMissing: string[]; computedChanged: string[]; seedChanged: string[]; defaultsChanged: string[]; parts: string[] };
const rows: Finding[] = [];
let oldMissing = 0;
for (const file of appFiles()) {
  let oldText: string;
  try { oldText = execFileSync("git", ["show", `${base}:${file}`], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); } catch { oldMissing++; continue; }
  const o = compile(JSON.parse(oldText)), n = compile(JSON.parse(readFileSync(file, "utf8")));
  const f: Finding = { app: n.utopia.id, kinds: [], actionsMissing: [], actionsChanged: [], computedMissing: [], computedChanged: [], seedChanged: [], defaultsChanged: [], parts: [] };
  for (const [k, v] of Object.entries(o.utopia.actions ?? {})) { if (!(k in (n.utopia.actions ?? {}))) f.actionsMissing.push(k); else if (!same(v, n.utopia.actions[k])) f.actionsChanged.push(k); }
  for (const [k, v] of Object.entries(o.utopia.computed ?? {})) { if (!(k in (n.utopia.computed ?? {}))) f.computedMissing.push(k); else if (!same(v, n.utopia.computed[k])) f.computedChanged.push(k); }
  const a = dm(o), b = dm(n);
  // an app may gain capability (extra ui/draft keys, extra shortcuts or schedule entries); what it had must stay (CONV2 gate: "extras only add")
  const kept = (x: J, y: J) => (x == null ? true : Array.isArray(x) ? x.every((e) => (y ?? []).some((q: J) => same(e, q))) : x && typeof x === "object" ? Object.entries(x).every(([k, v]) => same(v, y?.[k])) : same(x, y));
  for (const k of Object.keys(a)) if (["draft", "ui", "view"].includes(k) ? !kept(a[k], b[k]) : !same(a[k], b[k])) (["draft", "ui", "view"].includes(k) ? f.defaultsChanged : f.seedChanged).push(k);
  const po = parts(o), pn = parts(n);
  for (const k of Object.keys(po) as (keyof typeof po)[]) if (["schedule", "settings", "keys"].includes(k) ? !kept(po[k], pn[k]) : !same(po[k], pn[k])) f.parts.push(k);
  if (f.actionsMissing.length) f.kinds.push("actions-missing");
  if (f.actionsChanged.length) f.kinds.push("actions-changed");
  if (f.computedMissing.length || f.computedChanged.length) f.kinds.push("computed");
  if (f.seedChanged.length) f.kinds.push("seed");
  if (f.defaultsChanged.length) f.kinds.push("defaults");
  if (f.parts.length) f.kinds.push("parts:" + f.parts.join("+"));
  if (f.kinds.length) rows.push(f);
}
const count = (k: string) => rows.filter((r) => r.kinds.some((x) => x.startsWith(k))).length;
writeFileSync(out, JSON.stringify({ about: `apps at ${base} vs now, behaviour-bearing parts (actions, computed, seed, draft defaults, permissions, schedule, settings, keys, lists, shares, hosts). Entry = candidate silent regression.`, base, differing: rows.length, rows }) + "\n");
console.log(`base ${base}: not at base ${oldMissing}; differing ${rows.length}; actions-missing ${count("actions-missing")} actions-changed ${count("actions-changed")} computed ${count("computed")} seed ${count("seed")} defaults ${count("defaults")} parts ${count("parts")} -> ${out}`);
