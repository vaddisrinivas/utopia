// `npm run contracts:update` writes what the contract registry (contracts/registry.ts) generates; `npm run contracts:check` (CI, blocking) fails on any drift:
//   docs/contracts/<id>/<version>.schema.json   each published version of each schema: immutable once committed (a schema that changed needs a new version)
//   docs/contracts/<id>/latest.schema.json, docs/contracts/<id>.md, docs/contracts/index.md, contracts/index.json, packages/runtime/contracts.gen.ts
// and it fails when: a schema changed without a new version; a minor version removes or narrows anything (that needs a major, a migration entry and its no-loss test);
// a golden in contracts/goldens/<id>/<version>/ no longer validates against its own version's schema; the current version has no golden.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { CONTRACTS, policyOf, type Contract } from "../contracts/registry";

const OUT = "docs/contracts", brand = JSON.parse(readFileSync("brand.json", "utf8")) as { domain?: string };
const semver = /^\d+\.\d+\.\d+$/, major = (v: string) => Number(v.split(".")[0]);
const cmp = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split(".").map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
const stable = (c: Contract, v: string) => `${brand.domain ? `https://${brand.domain}` : ""}/contracts/${c.id}/${v}.schema.json`;
const schemaOf = (c: Contract) => ({ ...c.schema, $id: stable(c, c.version) });
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : undefined);
const versionsOf = (c: Contract) => (existsSync(join(OUT, c.id)) ? readdirSync(join(OUT, c.id)).flatMap((f) => /^(\d+\.\d+\.\d+)\.schema\.json$/.exec(f)?.[1] ?? []) : []).sort(cmp);

type S = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ptr = (root: S, ref: string): S => ref.slice(2).split("/").reduce((n: S, k) => n[decodeURIComponent(k)], root);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What the new schema no longer accepts of the old: a removed property, a narrowed type, enum or bound, a new required key. [] means every old document is still valid. */
export function breaks(o: S | boolean | undefined, n: S | boolean | undefined, ro: S = o as S, rn: S = n as S, path = "", seen = new Set<string>()): string[] {
  const at = (m: string) => `${path || "/"}: ${m}`;
  if (o === undefined || o === true || n === undefined || n === true) return [];
  if (o === false || n === false) return o === n ? [] : [at("a schema that allows nothing changed")];
  if (same(o, n) && same(ro.$defs ?? ro.definitions, rn.$defs ?? rn.definitions)) return []; // untouched (and what it points to is too)
  if ((o.$ref ?? "#")[0] !== "#" || (n.$ref ?? "#")[0] !== "#") return []; // a reference into another file (spec 2's shared types): that file has its own check
  if (o.$ref || n.$ref) { // resolve, once per pair (a recursive schema)
    const key = `${o.$ref ?? ""}|${n.$ref ?? ""}|${path.split("/").length > 40}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return breaks(o.$ref ? ptr(ro, o.$ref) : o, n.$ref ? ptr(rn, n.$ref) : n, ro, rn, path, seen);
  }
  if (!Object.keys(o).some((k) => !["description", "title", "$comment", "default"].includes(k))) return [];
  const out: string[] = [], sub = (a: S, b: S, p: string) => out.push(...breaks(a, b, ro, rn, p, seen));
  if (n.anyOf || n.oneOf) { // the old shape must fit some branch of the new one
    const alts: S[] = n.anyOf ?? n.oneOf;
    return alts.some((b) => !breaks(o, b, ro, rn, path, new Set(seen)).length) ? [] : [at("no longer fits the new alternatives")];
  }
  if (o.anyOf || o.oneOf) return (o.anyOf ?? o.oneOf).flatMap((a: S) => breaks(a, n, ro, rn, path, new Set(seen)));
  const types = (t: unknown) => (t === undefined ? undefined : new Set([t].flat()));
  const [ot, nt] = [types(o.type), types(n.type)];
  if (nt && (!ot || [...ot].some((t) => !nt.has(t) && !(t === "integer" && nt.has("number"))))) out.push(at(`type ${[...(ot ?? ["any"])]} → ${[...nt]}`));
  if (n.enum && (!o.enum || o.enum.some((e: unknown) => !n.enum.some((x: unknown) => same(x, e))))) out.push(at("enum narrowed"));
  if (n.const !== undefined && !same(o.const, n.const)) out.push(at("const changed"));
  for (const k of n.required ?? []) if (!(o.required ?? []).includes(k)) out.push(at(`"${k}" is now required`));
  for (const [k, ov] of Object.entries<S>(o.properties ?? {})) {
    if (!n.properties || !(k in n.properties)) { out.push(at(`"${k}" removed`)); continue; }
    sub(ov, n.properties[k], `${path}/${k}`);
  }
  if (o.additionalProperties !== false && n.additionalProperties === false) out.push(at("extra keys no longer allowed"));
  if (typeof o.additionalProperties === "object" && typeof n.additionalProperties === "object") sub(o.additionalProperties, n.additionalProperties, `${path}/*`);
  if (o.items && n.items && !Array.isArray(o.items)) sub(o.items, n.items, `${path}[]`);
  for (const [k, up] of [["minimum", 1], ["exclusiveMinimum", 1], ["minLength", 1], ["minItems", 1], ["minProperties", 1], ["maximum", -1], ["exclusiveMaximum", -1], ["maxLength", -1], ["maxItems", -1], ["maxProperties", -1]] as const) {
    if (n[k] !== undefined && (o[k] === undefined || (n[k] - o[k]) * up > 0)) out.push(at(`${k} tightened`));
  }
  if (n.pattern !== undefined && n.pattern !== o.pattern) out.push(at("pattern changed"));
  return out;
}

const published = (c: Contract) => [...new Set([...versionsOf(c), c.version])].sort(cmp);
const pad = (s: string) => s.replace(/\|/g, "\\|");
const page = (c: Contract) => {
  const p = policyOf(c), vs = published(c).reverse();
  const keys = Object.entries<S>((c.schema as S).properties ?? {}).map(([k, v]) => `| \`${k}\` | ${[v.type ?? (v.const !== undefined ? `const ${JSON.stringify(v.const)}` : v.$ref ? "ref" : "any")].flat().join(" / ")} | ${((c.schema as S).required ?? []).includes(k) ? "yes" : ""} | ${pad(String(v.description ?? ""))} |`);
  return `# ${c.title}

> Generated by \`npm run contracts:update\` from [contracts/registry.ts](../../contracts/registry.ts). Don't edit.

| | |
| --- | --- |
| id | \`${c.id}\` |
| version | **${c.version}** |
| owner | \`${c.owner}\` |
| carried by | ${c.carries} |
| schema | [${c.version}](${c.id}/${c.version}.schema.json) · [latest](${c.id}/latest.schema.json) · \`${stable(c, c.version)}\` |
| goldens | \`contracts/goldens/${c.id}/\` |

${c.about}

## Compatibility

- **Minor (x.Y.0):** ${p.minor}
- **Major (X.0.0):** ${p.major}
- **Deprecation window:** ${p.deprecation}
- **Migration path:** ${c.migrations.length ? c.migrations.map((m) => `from major ${m.from}: proved by \`${m.test}\``).join("; ") : "none yet: this is the first major. A major bump needs an entry here and a no-loss test."}

${keys.length ? `## Top-level fields\n\n| field | type | required | note |\n| --- | --- | --- | --- |\n${keys.join("\n")}\n\n` : ""}## Published versions

${vs.map((v) => `- [${v}](${c.id}/${v}.schema.json)`).join("\n")}
`;
};
const indexPage = () => `# Contracts

> Generated by \`npm run contracts:update\`. Machine-readable: [contracts/index.json](../../contracts/index.json). Policy: [maintainer/contracts.md](../maintainer/contracts.md).

| id | version | surface | owner | minor allows | major needs |
| --- | --- | --- | --- | --- | --- |
${CONTRACTS.map((c) => `| [\`${c.id}\`](${c.id}.md) | ${c.version} | ${c.surface} | \`${c.owner}\` | add optional | migration + no-loss test |`).join("\n")}
`;
const registryJson = () => ({
  $comment: "Generated by npm run contracts:update from contracts/registry.ts. Don't edit.",
  contracts: CONTRACTS.map((c) => ({
    id: c.id, surface: c.surface, title: c.title, version: c.version, owner: c.owner, carries: c.carries, schema: `docs/contracts/${c.id}/${c.version}.schema.json`, url: stable(c, c.version),
    published: published(c), compat: { minor: policyOf(c).minor, major: policyOf(c).major }, deprecation: policyOf(c).deprecation, migrations: c.migrations, goldens: `contracts/goldens/${c.id}`,
  })),
});
const gen = () => `// Generated by scripts/contracts.mts from contracts/registry.ts. Don't edit: run \`npm run contracts:update\`.\n// The contract versions this build reads and writes, for Settings › Diagnostics and the copied diagnostics.\nexport const CONTRACTS: readonly (readonly [id: string, version: string])[] = ${JSON.stringify(CONTRACTS.map((c) => [c.id, c.version]))};\n`;

/** Every file the registry generates, by path. */
export const wanted = (): Record<string, string> => ({
  ...Object.fromEntries(CONTRACTS.flatMap((c) => [[`${OUT}/${c.id}/${c.version}.schema.json`, json(schemaOf(c))], [`${OUT}/${c.id}/latest.schema.json`, json(schemaOf(c))], ...(c.id === "app.file" ? [[`${OUT}/${c.id}/v${major(c.version)}.schema.json`, json(schemaOf(c))]] : []), [`${OUT}/${c.id}.md`, page(c)]])), // app.file also at v<major>: what an app's `$schema` names
  [`${OUT}/index.md`]: indexPage(), "contracts/index.json": json(registryJson()), "packages/runtime/contracts.gen.ts": gen(),
});

const compile = (schema: S) => { const ajv = new (/2020-12/.test(schema.$schema ?? "") ? Ajv2020 : Ajv)({ allErrors: true, strict: false }); return Object.assign(ajv.compile(schema), { ajv }); };
const jsonFiles = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? jsonFiles(join(d, e.name)) : e.name.endsWith(".json") ? [join(d, e.name)] : [])) : []);
/** The documents (the witness directory, and the goldens of every earlier version of the major) that the current schema no longer accepts. */
function witnessed(c: Contract, prev: string): string[] {
  const ok = compile(schemaOf(c)), files = [...readdirSync(c.witness!).filter((f) => f.endsWith(".utopia.json")).map((f) => join(c.witness!, f)), ...versionsOf(c).filter((v) => major(v) === major(c.version) && cmp(v, c.version) < 0 && cmp(v, prev) <= 0).flatMap((v) => jsonFiles(`contracts/goldens/${c.id}/${v}`))];
  return files.filter((f) => !ok(JSON.parse(readFileSync(f, "utf8")))).map((f) => `${f} no longer validates`);
}

/** Everything wrong with the contracts as committed: [] when the registry, the published schemas, the goldens and the migrations agree. */
export function problems(): string[] {
  const bad: string[] = [], ids = new Set<string>();
  for (const c of CONTRACTS) {
    const tag = `${c.id}@${c.version}`;
    if (ids.has(c.id)) bad.push(`${c.id}: listed twice`);
    ids.add(c.id);
    if (!/^[a-z]+\.[a-z0-9.-]+$/.test(c.id) || !c.id.startsWith(`${c.surface}.`)) bad.push(`${c.id}: the id is "<surface>.<name>"`);
    if (!semver.test(c.version)) bad.push(`${c.id}: version "${c.version}" is not semver`);
    if (!existsSync(c.owner)) bad.push(`${tag}: owner file ${c.owner} does not exist`);
    const have = read(`${OUT}/${c.id}/${c.version}.schema.json`);
    if (have === undefined) bad.push(`${tag}: schema not published yet (npm run contracts:update)`);
    else if (have !== json(schemaOf(c))) {
      const old = JSON.parse(have), now = schemaOf(c), br = breaks(old, now);
      bad.push(`${tag}: the schema changed but the version did not. Bump the version in contracts/registry.ts (or the source it reads) and run npm run contracts:update. ${br.length ? `This is BREAKING (${br.slice(0, 3).join("; ")}${br.length > 3 ? "; …" : ""}): bump the MAJOR, add a migration entry and its no-loss test.` : "It only adds: bump the minor."}`);
    }
    const older = versionsOf(c).filter((v) => cmp(v, c.version) < 0), prev = older.at(-1);
    if (prev) {
      const was = JSON.parse(readFileSync(`${OUT}/${c.id}/${prev}.schema.json`, "utf8")), br = major(prev) === major(c.version) ? breaks(was, schemaOf(c)) : []; // a new major is allowed to break
      if (major(prev) === major(c.version) && br.length) {
        const proof = c.witness ? witnessed(c, prev) : undefined; // [] = every real document and every older golden still validates
        if (proof === undefined || proof.length) bad.push(`${c.id}: ${prev} → ${c.version} breaks old documents (${br.slice(0, 3).join("; ")}${proof?.length ? `; e.g. ${proof[0]}` : ""}): that needs a new major version`);
      }
    }
    for (const m of new Set(versionsOf(c).map(major))) {
      if (m < major(c.version)) {
        const mig = c.migrations.find((x) => x.from === m);
        if (!mig) bad.push(`${c.id}: major ${m} is no longer written but has no migration entry (contracts/registry.ts)`);
        else if (!existsSync(mig.test) || !readFileSync(mig.test, "utf8").includes(c.id)) bad.push(`${c.id}: migration from major ${m}: ${mig.test} must exist and name "${c.id}"`);
      }
    }
    for (const m of c.migrations) if (!existsSync(m.test)) bad.push(`${c.id}: migration test ${m.test} does not exist`);
    const gdir = `contracts/goldens/${c.id}`, gvs = existsSync(gdir) ? readdirSync(gdir).filter((v) => semver.test(v)) : [];
    if (!gvs.includes(c.version)) bad.push(`${tag}: no golden in ${gdir}/${c.version}/`);
    for (const v of gvs) {
      const sf = `${OUT}/${c.id}/${v}.schema.json`;
      if (!existsSync(sf)) { bad.push(`${c.id}: goldens for ${v}, which was never published`); continue; }
      const schema = JSON.parse(readFileSync(sf, "utf8")), ajv = new (/2020-12/.test(schema.$schema ?? "") ? Ajv2020 : Ajv)({ allErrors: true, strict: false });
      const ok = ajv.compile(schema);
      for (const f of readdirSync(join(gdir, v)).filter((x) => x.endsWith(".json"))) {
        const g = JSON.parse(readFileSync(join(gdir, v, f), "utf8"));
        if (!ok(g)) bad.push(`${c.id}@${v} golden ${f} no longer validates: ${ajv.errorsText(ok.errors, { dataVar: "" }).slice(0, 200)}`);
      }
    }
  }
  for (const [path, text] of Object.entries(wanted())) if (!/\.schema\.json$/.test(path) || /latest|\/v\d+\.schema/.test(path)) if (read(path) !== text) bad.push(`${path} is out of date (npm run contracts:update)`);
  return [...new Set(bad)];
}

if (process.argv[1]?.endsWith("contracts.mts")) {
  const update = process.argv.includes("--update");
  if (update) {
    for (const [path, text] of Object.entries(wanted())) {
      if (/\.schema\.json$/.test(path) && !/latest|\/v\d+\.schema/.test(path) && existsSync(path) && read(path) !== text) continue; // published versions are immutable: problems() says what to do
      if (read(path) === text) continue;
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
      console.log(`wrote ${path}`);
    }
  }
  const bad = problems();
  if (bad.length) console.error(`contracts: ${bad.length} problem${bad.length > 1 ? "s" : ""}\n${bad.map((b) => `  - ${b}`).join("\n")}`);
  else console.log(`contracts: ${CONTRACTS.length} contracts, all published, goldens and migrations agree`);
  process.exit(bad.length ? 1 : 0);
}
