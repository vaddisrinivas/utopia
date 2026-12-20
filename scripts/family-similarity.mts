// Family similarity (CONV1, ADR 0089): for every app, how much of it each real parts-family makes (family + extras), by script. Read-only.
//   tsx scripts/family-similarity.mts [--out docs/roadmap/reports/CONV1-similarity.json]
// score = 1 - extrasUnits/appUnits; units = components, actions, computed paths, list fields, seed rows, permissions, top keys, dropped bits.
// equal = the spec (family+extras) builds and its app equals the original (same check as spec-coverage); replay = app has a parity recording.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { appFiles, compile } from "./lib/catalog";
import { MARK, compose, loadPart, loadTemplate, families, useCatalog } from "./lib/familygen.mjs";
import { buildSpec } from "./spec-build.mjs";
import { decompile, diff, extras, withExtras, type Extras } from "../packages/ai/decompile";
import { shortlist } from "../packages/ai/shortlist";
import { check, lint } from "../packages/runtime/package";

const memo = <T,>(f: (k: string) => T) => { const m = new Map<string, T>(); return (k: string) => (m.has(k) ? m.get(k)! : (m.set(k, f(k)), m.get(k)!)); };
useCatalog({ part: memo((id) => JSON.parse(readFileSync(`catalog/parts/${id}.json`, "utf8"))), template: memo((f) => JSON.parse(readFileSync(`catalog/families/${f}.template.json`, "utf8"))) });
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const n = (x: unknown) => (Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).length : 0);
const comps = (p: J) => (p.messages ?? []).reduce((s: number, m: J) => s + (m.createSurface?.components?.length ?? 0), 0);
const seed = (p: J) => Object.values(p.messages?.[0]?.createSurface?.dataModel ?? {}).reduce((s: number, v) => s + (Array.isArray(v) ? v.length : 0), 0) as number;
const fieldsN = (l: J) => Object.values(l ?? {}).reduce((s: number, f) => s + n(f), 0) as number;
const unitsApp = (p: J) => { const u = p.utopia; return comps(p) + n(u.actions) + n(u.computed) + fieldsN(u.lists) + seed(p) + n(u.permissions) + Math.max(0, n(u) - 8); };
const unitsExtras = (x: Extras) => comps({ messages: [{ createSurface: { components: Object.values(x.buttons ?? {}).flat() } }] }) + comps({ messages: x.surfaces ?? [] }) + Object.values(x.props ?? {}).reduce((s, o) => s + n(o), 0) + n(x.actions) + n(x.computed) + fieldsN(x.lists) + fieldsN(x.fields) + (x.data ? Object.values(x.data).reduce((s: number, v) => s + (Array.isArray(v) ? v.length : 1), 0) : 0) + n(x.permissions) + n(x.top) + n(x.dropActions) + n(x.dropPermissions) + n(x.dropComputed);
const canon = (x: J): J => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const strip = (t: string) => { const j = JSON.parse(t); delete j.utopia?.[MARK]; return JSON.stringify(canon(compile(j))); };
const recorded = new Set(Object.keys(JSON.parse(readFileSync("test/parity/recordings.json", "utf8"))).concat(Object.values(JSON.parse(readFileSync("test/parity/recordings.json", "utf8"))).flatMap((v: J) => (Array.isArray(v) ? v.map((r: J) => r.app) : v && typeof v === "object" ? Object.keys(v) : []))));

const TOKS = new Map<string, Set<string>>();
const SPECS = new Map<string, unknown>();
const fams = families().filter((f) => { const t = loadTemplate(f) as J; return t?.parts && !t.shell; });
export type Row = { app: string; existing: boolean; category: string; lists: number; surfaces: number; perms: string[]; file: string; bestFamily: string | null; score: number; extrasSize: number; appSize: number; equal: boolean; equivalent: boolean; buildRatio: number | null; replay: boolean; bucket: "A" | "B" | "C" | "F"; why: string; second?: string; sig: string; tied: number; top3: { family: string; score: number }[] };
function one(file: string): Row {
  const raw = JSON.parse(readFileSync(file, "utf8")), p = compile(raw), id = p.utopia.id as string, appSize = unitsApp(p);
  const toks = new Set<string>([...Object.entries(p.utopia.lists ?? {}).flatMap(([l, f]) => Object.keys(f as J).map((k) => `${l}.${k}`)), ...Object.keys(p.utopia.actions ?? {}).map((a) => `act:${a}`)]);
  TOKS.set(id, toks);
  const sig = `${decompile(p, fams[0]) === "no-list" ? "nolist" : "list"}|${Object.values(p.utopia.lists ?? {}).map((l) => Object.entries(l as J).map(([k, t]) => `${k}:${t}`).sort().join(",")).sort().join(";")}|${Object.keys(p.utopia.actions ?? {}).sort().join(",")}`;
  const cands: { family: string; score: number; extrasSize: number; equal: boolean; equivalent: boolean; ratio: number | null; why: string; spec?: unknown }[] = [];
  const have = Object.keys(p.utopia.lists ?? {}).flatMap((l) => Object.keys(p.utopia.lists[l]));
  const mine: string[] = p.utopia.permissions ?? [], actions = Object.keys(p.utopia.actions ?? {});
  for (const fam of fams) {
    const t = loadTemplate(fam) as J;
    const perms = (q: string) => (loadPart(q).perms ?? []) as string[];
    const omit = t.parts.filter((x: string) => !t.optIn?.includes(x) && !perms(x).every((q) => mine.includes(q)));
    const opt = (t.optIn ?? []).filter((o: string) => { const sh = Object.keys(loadPart(o).extend?.shape ?? {}); return perms(o).every((q) => mine.includes(q)) && (sh.length ? sh.every((k) => have.includes(k)) : Object.keys(loadPart(o).actions ?? {}).some((a) => actions.includes(a))); });
    const v = decompile(p, fam, opt);
    if (typeof v === "string") { cands.push({ family: fam, score: 0, extrasSize: appSize, equal: false, equivalent: false, ratio: null, why: v }); continue; }
    v.omit = omit;
    try {
      const made = compose(v) as never, x = extras(p, made), why = diff(p, withExtras(made, x));
      const xs = unitsExtras(x), score = Math.max(0, 1 - xs / Math.max(1, appSize));
      let equal = false, equivalent = false, ratio: number | null = null, w = why.slice(0, 3).join("+");
      if (!why.length) {
        const known = [...check(p, false, true), ...lint(p)]; if (known.length) x.known = known;
        try { const built = buildSpec({ spec: "1", variant: v, extras: x } as never); equal = strip(built) === strip(JSON.stringify(raw)); equivalent = true; ratio = +(built.length / JSON.stringify(raw).length).toFixed(2); } catch (e) { w = "build:" + (e as Error).message.replace(/^[^:]*: /, "").slice(0, 50); }
      }
      cands.push({ family: fam, score: why.length || w.startsWith("build") ? Math.min(score, 0.5) : score, extrasSize: xs, equal, equivalent, ratio, why: w, spec: { spec: "1", variant: v, ...(Object.keys(x).length ? { extras: x } : {}) } });
    } catch (e) { cands.push({ family: fam, score: 0, extrasSize: appSize, equal: false, equivalent: false, ratio: null, why: "compose:" + (e as Error).message.slice(0, 40) }); }
  }
  // many families make the same share of an app (shared core parts): ties go to the family whose words match the app's name and description (the app-maker's own shortlist)
  const rank = shortlist(`${p.name} ${p.description ?? ""} ${have.join(" ")}`, fams.length, undefined, fams), pos = (f: string) => { const i = rank.indexOf(f); return i < 0 ? 99 : i; };
  cands.sort((a, b) => b.score - a.score || a.extrasSize - b.extrasSize || pos(a.family) - pos(b.family));
  const b = cands[0], ok = b && b.score > 0;
  if (ok && b.spec) SPECS.set(id, b.spec);
  return { app: id, existing: fams.includes(raw.utopia?.[MARK]?.family), category: String(p.utopia.category ?? ""), lists: n(p.utopia.lists), surfaces: (p.messages ?? []).filter((m: J) => m.createSurface).length, perms: mine, file, bestFamily: ok ? b.family : null, score: ok ? +b.score.toFixed(3) : 0, extrasSize: ok ? b.extrasSize : appSize, appSize, equal: !!ok && b.equal, equivalent: !!ok && b.equivalent, buildRatio: ok ? b.ratio : null, replay: recorded.has(id), bucket: raw.utopia?.[MARK] && raw.utopia[MARK].family !== "carried" ? "F" : ok && b.score >= 0.95 && b.equivalent ? "A" : ok && b.score >= 0.7 ? "B" : "C", why: ok ? b.why : cands[0]?.why ?? "none", sig, tied: cands.filter((c) => c.score === b.score).length, top3: cands.slice(0, 3).map((c) => ({ family: c.family, score: +c.score.toFixed(3) })) };
}
if (process.argv[1]?.endsWith("family-similarity.mts")) {
  const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "docs/roadmap/reports/CONV1-similarity.json";
  const rows = appFiles().map(one);
  // D: same family + same list shape + same action set = near-duplicates (variants of one app)
  const groups = new Map<string, string[]>();
  for (const r of rows) if (r.bestFamily && !r.sig.startsWith("nolist")) groups.set(`${r.bestFamily}|${r.sig}`, [...(groups.get(`${r.bestFamily}|${r.sig}`) ?? []), r.app]);
  const dups = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
  // near-duplicates: same list fields and actions to >=85% (Jaccard), >=6 tokens, any family; grouped by union-find
  const ids = rows.map((r) => r.app), par = new Map(ids.map((i) => [i, i])), find = (x: string): string => (par.get(x) === x ? x : (par.set(x, find(par.get(x)!)), par.get(x)!));
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const a = TOKS.get(ids[i])!, b = TOKS.get(ids[j])!; if (a.size < 6 || b.size < 6) continue; let k = 0; for (const t of a) if (b.has(t)) k++; if (k / (a.size + b.size - k) >= 0.85) par.set(find(ids[i]), find(ids[j])); }
  const nearMap = new Map<string, string[]>(); for (const i of ids) nearMap.set(find(i), [...(nearMap.get(find(i)) ?? []), i]);
  const near = [...nearMap.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
  const dupOf = new Set([...dups.flat(), ...near.flat()]);
  const doc = { about: "CONV1 family similarity (scripts/family-similarity.mts). bucket F: already a real family app (stamp); A: score>=0.95 and the spec builds an app equivalent to it (diff() empty, check/lint clean); equal = canonical-equal; B: 0.70-0.95 (or equal-less >=0.95); C: <0.70 or no list.", families: fams, total: rows.length, rows: rows.map(({ sig, ...r }) => ({ ...r, dup: dupOf.has(r.app) })), duplicateGroups: dups, nearDuplicateGroups: near };
  writeFileSync(out, JSON.stringify(doc) + "\n");
  if (process.argv.includes("--emit")) { // dry-run converter: bucket A specs go to DIR (never apps/ or specs/), rebuilt and compared
    const dir = process.argv[process.argv.indexOf("--emit") + 1]; mkdirSync(dir, { recursive: true });
    let wrote = 0, same = 0, fail = 0; const bad: string[] = [];
    const min = process.argv.includes("--min") ? +process.argv[process.argv.indexOf("--min") + 1] : 0.95;
    for (const r of rows.filter((x) => !x.existing && x.equivalent && x.score >= min)) {
      const spec = SPECS.get(r.app); writeFileSync(`${dir}/${r.app}.spec.json`, JSON.stringify(spec, null, 1) + "\n"); wrote++;
      try { if (strip(buildSpec(spec as never)) === strip(readFileSync(r.file, "utf8"))) same++; else bad.push(r.app); } catch { fail++; bad.push(r.app); }
    }
    console.log(`emit ${wrote} specs (not yet family-backed, score>=${min}, equivalent) to ${dir}; built ok and canonical-equal to original: ${same}; built but not byte-canonical: ${wrote - same - fail}; build failed: ${fail}`);
    writeFileSync(`${dir}/_differ.json`, JSON.stringify(bad));
  }
  const c = (b: string) => rows.filter((r) => r.bucket === b).length;
  console.log(`apps ${rows.length} | F(done) ${c("F")} A ${c("A")} B ${c("B")} C ${c("C")} | sameShape ${dups.length} near ${near.length} (apps in either ${dupOf.size}) | families ${fams.length} -> ${out}`);
}
