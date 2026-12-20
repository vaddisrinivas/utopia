// Spec coverage (ADR 0089): decompile every app to a spec, compose it again, say which apps are exact / equivalent / need a family / need the escape hatch.
//   tsx scripts/spec-coverage.mts [--write]   --write: specs/apps/<id>.spec.json for equivalent apps + docs/roadmap/reports/SPEC1-coverage.md
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { appFiles, compile, presetFiles } from "./lib/catalog";
import { withPresets } from "../packages/runtime/presets";
import { MARK, compose, loadPart, loadTemplate, families, useCatalog } from "./lib/familygen.mjs";

// every compose reads the same part files; read each once
const memo = <T,>(f: (k: string) => T) => { const m = new Map<string, T>(); return (k: string) => (m.has(k) ? m.get(k)! : (m.set(k, f(k)), m.get(k)!)); };
useCatalog({ part: memo((id) => JSON.parse(readFileSync(`catalog/parts/${id}.json`, "utf8"))), template: memo((f) => JSON.parse(readFileSync(`catalog/families/${f}.template.json`, "utf8"))) });
import { check, lint } from "../packages/runtime/package";
import { buildSpec, shellSpec } from "./spec-build.mjs";
import { decompile, diff, extras, withExtras } from "../packages/ai/decompile";

export type Result = { file: string; id: string; bucket: "exact" | "equivalent" | "shell" | "needs-new-family" | "needs-escape-hatch"; family?: string; spec?: unknown; why: string[] };
const strip = (t: string) => { const j = JSON.parse(t); delete j.utopia?.[MARK]; return JSON.stringify(j); };

/** Presets patch their base app by path, so a base stays hand-written (families.mts does the same). */
const bases = new Set(["apps/presets", "apps/retired/presets"].filter(existsSync).flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`${d}/${f}`, "utf8")).extends as string)));
/** Presets of `id` expand the same on the hand-written base and on the base its spec makes (presets patch by path, so the base may be rebuilt only then). */
const presetsOf = (id: string) => ["apps/presets", "games/presets", "apps/retired/presets"].flatMap((d) => presetFiles(d)).filter((x) => x.preset.extends === id).map((x) => x.preset);
function presetsAgree(id: string, raw: unknown, built: unknown): boolean {
  const run = (base: unknown) => { try { const b = JSON.parse(JSON.stringify(base)); delete b.utopia?.[MARK]; return JSON.stringify(withPresets([b], presetsOf(id)).slice(1)); } catch { return "throws"; } };
  const a = run(raw); return a !== "throws" && a === run(built);
}
/** Apps whose converted form failed the smoke test (test/apps.test.tsx): stay hand-written, with the reason. */
const hold: Record<string, string> = existsSync("specs/hold.json") ? JSON.parse(readFileSync("specs/hold.json", "utf8")) : {};
/** An app no parts family makes yet: a shell family (singleton, turns, calendar, listed) holds its meta and the spec carries its pieces as extras; the output is the very same file. */
function shelled(file: string, id: string, p: ReturnType<typeof compile>, why: string[], raw: Record<string, unknown>): Result {
  const spec = shellSpec(raw, { known: [...check(p, false, true), ...lint(p)], unstamped: bases.has(id) });
  return { file, id, bucket: "shell", family: spec.variant.family, spec, why };
}
export function analyse(file: string): Result {
  const r = analyse1(file);
  if (!r.bucket.startsWith("needs")) return r;
  const rawApp = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  if (rawApp.utopia) delete (rawApp.utopia as Record<string, unknown>)[MARK];
  const c = shelled(file, r.id, compile(rawApp), r.why, rawApp);
  try { buildSpec(c.spec as never); } catch (e) { return { ...r, why: [...r.why, "carry-failed:" + (e as Error).message.slice(0, 80)] }; }
  if (bases.has(r.id) && !presetsAgree(r.id, JSON.parse(readFileSync(file, "utf8")), JSON.parse(buildSpec(c.spec as never)))) return { ...r, bucket: "needs-escape-hatch", why: [...r.why, "preset-base: carried form changes what its presets make"] };
  return c;
  return r;
}
function analyse1(file: string): Result {
  const raw = JSON.parse(readFileSync(file, "utf8")), p = compile(raw), id = p.utopia.id as string;
  if (hold[id]) return { file, id, bucket: "needs-new-family", why: ["hold:" + hold[id]] }; // no parts family makes it as it is: a shell family holds it
  if (raw.utopia?.[MARK]?.family === "carried") return { file, id, bucket: "needs-new-family", why: ["no-parts-family"] }; // an old whole-app carry: moves to a shell family
  if (raw.utopia?.[MARK]) return { file, id, bucket: loadTemplate(raw.utopia[MARK].family)?.shell ? "shell" : "exact", family: raw.utopia[MARK].family, why: [] }; // already made from catalog/variants or a shell family
  let best: { fam: string; why: string[]; spec?: unknown } = { fam: "", why: ["no-list"] };
  for (const fam of families()) {
    const t = loadTemplate(fam); if (!t?.parts) continue;
    const have = Object.keys(p.utopia.lists ?? {}).flatMap((l) => Object.keys(p.utopia.lists[l]));
    // the app's own permissions bound the spec: parts that would ask for more are omitted, optional parts it already uses are taken
    const mine: string[] = p.utopia.permissions ?? [], actions = Object.keys(p.utopia.actions ?? {});
    const perms = (id: string) => (loadPart(id).perms ?? []) as string[];
    const omit = t.parts.filter((x) => !t.optIn?.includes(x) && !perms(x).every((q) => mine.includes(q)));
    const opt = (t.optIn ?? []).filter((o) => { const sh = Object.keys(loadPart(o).extend?.shape ?? {}); return perms(o).every((q) => mine.includes(q)) && (sh.length ? sh.every((k) => have.includes(k)) : Object.keys(loadPart(o).actions ?? {}).some((a) => actions.includes(a))); });
    for (const w of [opt]) {
      const v = decompile(p, fam, w);
      if (typeof v === "string") { best = best.fam ? best : { fam, why: [v] }; continue; }
      v.omit = omit;
      try {
        const made = compose(v) as never, x = extras(p, made), why = diff(p, withExtras(made, x));
        if (!best.fam || why.length < best.why.length || best.why[0] === "no-list" || best.why[0] === "choice-without-options") best = { fam, why, spec: { spec: "1", variant: v, ...(Object.keys(x).length ? { extras: x } : {}) } };
        if (!why.length) break;
      } catch (e) { if (!best.fam) best = { fam, why: ["compose:" + (e as Error).message.slice(0, 40)] }; }
    }
    if (best.spec && !best.why.length) break;
  }
  if (!best.spec) return { file, id, bucket: "needs-escape-hatch", why: best.why };
  if (best.why.length) return { file, id, bucket: "needs-new-family", family: best.fam, why: best.why };
  let exact = false;
  const known = [...check(p, false, true), ...lint(p)];
  if (known.length) { const sp = best.spec as { extras?: Record<string, unknown> }; sp.extras = { ...sp.extras, known }; }
  try { exact = strip(buildSpec(best.spec as never)) === strip(JSON.stringify(raw)); } catch (e) { return { file, id, bucket: "needs-new-family", family: best.fam, why: ["build-check:" + (e as Error).message.replace(/^[^:]*: /, "").slice(0, 70)] }; }
  // compact: a spec may not make a bigger app than the one written by hand (the catalog has a size budget)
  if (!exact && buildSpec(best.spec as never).length > JSON.stringify(raw).length * 1.02) return { file, id, bucket: "needs-new-family", family: best.fam, why: ["bigger-than-original"] };
  // a preset patches its base by path, so a base is spec-backed only when its spec makes the very same file
  if (bases.has(id) && !exact && !presetsAgree(id, raw, JSON.parse(buildSpec(best.spec as never)))) return { file, id, bucket: "needs-new-family", family: best.fam, why: ["preset-base-differs"] };
  return { file, id, bucket: exact ? "exact" : "equivalent", family: best.fam, spec: best.spec, why: [] };
}

if (process.argv[1]?.endsWith("spec-coverage.mts")) {
  const files = appFiles().filter((f) => !f.includes("/retired/") || true);
  const res = files.map(analyse), by: Record<string, Result[]> = {};
  for (const r of res) (by[r.bucket] ??= []).push(r);
  const n = (k: string) => by[k]?.length ?? 0;
  const clusters = new Map<string, string[]>();
  for (const r of res.filter((x) => x.bucket === "shell" || x.bucket.startsWith("needs"))) { const k = `${r.bucket}: ${r.why.map((w) => (w.startsWith("build-check") ? w.replace(/[0-9]+/g, "N").slice(0, 80) : w.replace(/:.*/, ""))).filter((v, i, a) => a.indexOf(v) === i).sort().join("+") || "?"}`; clusters.set(k, [...(clusters.get(k) ?? []), r.id]); }
  const top = [...clusters].sort((a, b) => b[1].length - a[1].length).slice(0, 15).map(([k, v]) => `| ${k} | ${v.length} | ${v.slice(0, 8).join(", ")}${v.length > 8 ? ", ..." : ""} |`);
  const done = n("exact") + n("equivalent") + n("shell");
  const text = `# Spec coverage (ADR 0089)\n\nWritten by \`tsx scripts/spec-coverage.mts --write\`. ${res.length} app files (apps/ and games/).\n\n| Bucket | Apps |\n|---|---|\n| exact | ${n("exact")} |\n| equivalent | ${n("equivalent")} |\n| shell (no parts family yet: singleton, turns, calendar, listed) | ${n("shell")} |\n| needs-new-family | ${n("needs-new-family")} |\n| needs-escape-hatch | ${n("needs-escape-hatch")} |\n| **spec-backed** | **${done} (${Math.round((100 * done) / res.length)}%)** |\n\n## Shell apps and what parts family each could move to\n\n| Cluster (what differs) | Apps | Examples |\n|---|---|---|\n${top.join("\n")}\n`;
  console.log(text);
  if (process.argv.includes("--write")) {
    mkdirSync("specs/apps", { recursive: true }); mkdirSync("docs/roadmap/reports", { recursive: true });
    for (const r of res) if (r.spec) writeFileSync(`specs/apps/${r.id}.spec.json`, JSON.stringify(r.spec, null, 1) + "\n");
    writeFileSync("docs/roadmap/reports/SPEC1-coverage.md", text);
  }
  void existsSync;
}
