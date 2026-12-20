// Conversion gate (CONV2, ADR 0089): a family+extras spec may replace a hand-written app only if it keeps EVERY original behaviour and only adds.
//   tsx scripts/conv-gate.mts SPEC_DIR [--out FILE.json] [--install]   (--install writes specs/apps/<id>.spec.json for passing apps; default is report only)
// Per app: spec builds (schema+check+lint inside buildSpec) -> actions, computed, seed rows, draft/ui defaults, lists, perms, schedule, settings, keys, shares, hosts all kept
// (canonical-equal, extras may add) -> FAM1 device lints for every class the family supports. Deterministic, no LLM, no network.
import { readdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { appFiles, compile } from "./lib/catalog";
import { buildSpec } from "./spec-build.mjs";
import { CLASSES, devices, lint as devLint, resolve } from "./lib/familyDevices.mjs";
import { useCatalog } from "./lib/familygen.mjs";

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
useCatalog({ part: (id) => JSON.parse(readFileSync(`catalog/parts/${id}.json`, "utf8")), template: (f) => JSON.parse(readFileSync(`catalog/families/${f}.template.json`, "utf8")) });
const canon = (x: J): J => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const same = (a: J, b: J) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));
const dm = (p: J) => p.messages?.[0]?.createSurface?.dataModel ?? {};
/** what the built app lost or changed against the original (empty = it only adds) */
export function lost(o: J, n: J): string[] {
  const out: string[] = [], a = o.utopia, b = n.utopia;
  for (const [k, v] of Object.entries(a.actions ?? {})) if (!same(v, b.actions?.[k])) out.push(`action:${k}`);
  for (const [k, v] of Object.entries(a.computed ?? {})) if (!same(v, b.computed?.[k])) out.push(`computed:${k}`);
  const x = dm(o), y = dm(n);
  for (const k of Object.keys(x)) {
    if (["draft", "ui", "view"].includes(k)) { for (const [f, v] of Object.entries(x[k] ?? {})) if (!same(v, y[k]?.[f])) out.push(`default:${k}.${f}`); }
    else if (!same(x[k], y[k])) out.push(`seed:${k}`);
  }
  for (const [l, fs] of Object.entries(a.lists ?? {}) as [string, J][]) for (const [f, t] of Object.entries(fs)) if (b.lists?.[l]?.[f] !== t) out.push(`field:${l}.${f}`);
  if (!same([...(a.permissions ?? [])].sort(), [...(b.permissions ?? [])].sort())) out.push("permissions");
  const has = (x: J, y: J) => (Array.isArray(x) ? x.every((e) => (y ?? []).some((q: J) => same(e, q))) : Object.entries(x ?? {}).every(([k, v]) => same(v, y?.[k])));
  for (const k of ["schedule", "settings", "keys"]) if (!has(a[k], b[k])) out.push(k); // the app's own must stay; the family may add
  for (const k of ["shares", "hosts"]) for (const h of a[k] ?? []) if (!(b[k] ?? []).includes(h)) out.push(`${k}:${h}`);
  return out;
}
/** One spec through the gate: the stage it stops at (build, kept, devices) or "pass". `orig` = the hand-written app file (v2). */
export function gateOne(spec: J, orig: J, dv = devices()): { stage: string; why?: string; family?: string; built?: J } {
  let built: J; try { built = JSON.parse(buildSpec(spec)); } catch (e) { return { stage: "build", why: (e as Error).message.slice(0, 300) }; }
  const l = lost(compile(orig), compile(built));
  if (l.length) return { stage: "kept", why: l.slice(0, 6).join(",") };
  const fam = spec.variant.family, bad = CLASSES.flatMap((c) => { const r = resolve(dv, fam, c); return r.status === "gap" ? [`${c}:gap`] : devLint(dv, compile(built), r.status, c).map((m) => `${c}:${m}`); });
  return bad.length ? { stage: "devices", family: fam, why: bad.slice(0, 3).join(";") } : { stage: "pass", family: fam, built };
}
if (process.argv[1]?.endsWith("conv-gate.mts")) {
  const dir = process.argv[2], dv = devices(), orig = new Map(appFiles().map((f) => [f.split("/").pop()!.replace(/\.utopia\.json$/, ""), f]));
  const arg = (k: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);
  const rows: J[] = [], stage: Record<string, number> = { specs: 0, built: 0, kept: 0, devices: 0 };
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".spec.json"))) {
    const id = f.replace(/\.spec\.json$/, ""), spec = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")); stage.specs++;
    const r = gateOne(spec, JSON.parse(readFileSync(orig.get(id)!, "utf8")), dv);
    if (r.stage !== "build") stage.built++; if (r.stage === "devices" || r.stage === "pass") stage.kept++; if (r.stage === "pass") stage.devices++;
    rows.push({ app: id, stage: r.stage, ...(r.family ? { family: r.family } : {}), ...(r.why ? { why: r.why } : {}) });
    if (r.stage === "pass" && process.argv.includes("--install")) copyFileSync(`${dir}/${f}`, `specs/apps/${id}.spec.json`);
  }
  writeFileSync(arg("--out") ?? `${dir}/_gate.json`, JSON.stringify({ stage, rows }, null, 1));
  console.log(JSON.stringify(stage), "pass", rows.filter((r) => r.stage === "pass").length);
}
