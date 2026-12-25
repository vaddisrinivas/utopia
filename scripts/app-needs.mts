// Apps say which features they need (`utopia.needs`), so a Utopia without one says "needs a newer Utopia" instead of opening the app half working.
// Which features have to be named is not remembered by anybody: every component, function, op, native, `utopia` key and listed argument (`arg:function.name`) that is not in packages/runtime/needsBase.json.
//   tsx scripts/app-needs.mts           write the names into apps/ and games/   |   --check   exit 1 and list the apps that miss one
//   tsx scripts/app-needs.mts --base    (run in a checkout of the release to count from) rewrite needsBase.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CAPABILITIES } from "@utopia/runtime/package";
import { withPresets, type Preset } from "@utopia/runtime/presets";
import { v2to1 } from "@utopia/spec/src/v1to2";

const BASE = `${import.meta.dirname}/../packages/runtime/needsBase.json`;
const base = new Set<string>(existsSync(BASE) ? (JSON.parse(readFileSync(BASE, "utf8")) as string[]) : []);

/** The features `app` (a spec 2 or compiled file) uses that have to be named. */
export function newer(app: object): string[] {
  const out = new Set<string>(), add = (kind: string, name: unknown) => { const n = `${kind}:${String(name)}`; if (CAPABILITIES.has(n) && !base.has(n)) out.add(n); };
  const walk = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if (typeof o.component === "string") add("component", o.component);
    if (typeof o.call === "string") add("function", o.call);
    if (typeof o["@call"] === "string") add("function", o["@call"]);
    const fn = o.call ?? o["@call"];
    if (typeof fn === "string") Object.keys((o.args ?? {}) as object).forEach((k) => add("arg", `${fn}.${k}`));
    if (typeof o.op === "string") add("op", o.op);
    if (o.op === "native") add("native", o.name);
    Object.values(o).forEach(walk);
  };
  const whole = "spec" in app ? (v2to1(structuredClone(app) as never) as object) : app;
  walk(whole);
  Object.keys((whole as { utopia?: object }).utopia ?? {}).forEach((k) => add("key", k));
  return [...out].sort();
}
/** `app` with what it uses added to `utopia.needs`; the same object when nothing is missing. */
export function withNeeds<T extends { utopia?: object }>(app: T): T {
  const had = (app.utopia as { needs?: unknown } | undefined)?.needs, list = Array.isArray(had) ? (had as string[]) : [];
  const miss = newer(app).filter((n) => !list.includes(n));
  return miss.length ? { ...app, utopia: { ...app.utopia, needs: [...list, ...miss] } } : app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--base")) writeFileSync(BASE, `${JSON.stringify([...CAPABILITIES].sort())}\n`);
  else {
    const check = process.argv.includes("--check"), bad: string[] = [], count: Record<string, number> = {};
    let seen = 0;
    for (const dir of ["apps", "apps/retired", "games"]) for (const f of existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".utopia.json")) : []) {
      const text = readFileSync(`${dir}/${f}`, "utf8"), app = JSON.parse(text) as { utopia?: object }, next = withNeeds(app);
      seen++;
      if (next === app) continue;
      newer(app).forEach((n) => (count[n] = (count[n] ?? 0) + 1));
      bad.push(`${dir}/${f}`);
      if (!check) writeFileSync(`${dir}/${f}`, `${JSON.stringify(next)}${text.endsWith("\n") ? "\n" : ""}`);
    }
    // a preset has no file of its own to write into: what it adds to its base is only checked
    const read = (dir: string, end: string) => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(end)).map((n) => JSON.parse(readFileSync(`${dir}/${n}`, "utf8"))) : []);
    const presets = ["apps/presets", "apps/retired/presets"].flatMap((d) => read(d, ".preset.json")) as Preset[];
    const whole = withPresets(["apps", "apps/retired"].flatMap((d) => read(d, ".utopia.json")).map(withNeeds) as never, presets) as object[];
    for (const app of whole.slice(-presets.length)) if (presets.length && withNeeds(app as { utopia?: object }) !== app) bad.push(`preset ${(app as { utopia: { id: string } }).utopia.id}`);
    seen += presets.length;
    console.log(`${seen} apps, ${bad.length} ${check ? "miss a name" : "written"}`, JSON.stringify(count));
    if (check && bad.length) { console.error(bad.join("\n")); process.exit(1); }
  }
}
