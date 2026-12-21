// One-off migration (ADR 0089): name each app's seed lists in `utopia.data.sample`, so the explicit marker keeps today's behaviour. Run: npx tsx scripts/mark-samples.mts [dir ...]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
let changed = 0;
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".utopia.json") ? [join(d, e.name)] : []);
for (const f of (process.argv.length > 2 ? process.argv.slice(2) : ["apps"]).flatMap(walk)) {
  const raw = readFileSync(f, "utf8"), j = JSON.parse(raw), msgs = Array.isArray(j.messages) ? j.messages : [];
  const start = Object.assign({}, ...msgs.map((m: any) => m?.createSurface?.dataModel ?? {}));
  const keys = Object.entries(start).filter(([k, v]) => !k.startsWith("$") && Array.isArray(v) && v.length > 0 && v.every((r) => isObj(r) && typeof r.id === "string")).map(([k]) => k);
  if (!keys.length) continue;
  const u = j.spec === "2" ? j.utopia.data ??= {} : j.utopia;
  if (JSON.stringify(u.sample) === JSON.stringify(keys)) continue;
  u.sample = keys;
  const indent = raw.startsWith("{\n") ? 2 : 0;
  writeFileSync(f, JSON.stringify(j, null, indent || undefined) + (raw.endsWith("\n") ? "\n" : ""));
  changed++;
}
console.log(`${changed} apps marked`);
