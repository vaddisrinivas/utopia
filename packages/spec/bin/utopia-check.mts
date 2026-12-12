#!/usr/bin/env -S npx tsx
// Check app files the way Utopia does: utopia-check <file|dir>…  (npm run check-app -- apps/water.utopia.json)
// A dir is searched for *.utopia.json. Errors are check() (install refuses the file); warnings are lint() and the JSON Schema
// (packages/spec/utopia-v1.schema.json: it installs, the catalog gate refuses). Exit 1 on any error.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { check, lint, type UtopiaPackage } from "../../../src/utopia/package";

const schema = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../utopia-v1.schema.json"), "utf8"));
const shape = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
const files = (a: string): string[] => (statSync(a).isDirectory() ? readdirSync(a).sort().flatMap((f) => files(join(a, f))) : [a]);
const sibling = (f: string) => (id: string) => (existsSync(join(dirname(f), `${id}.utopia.json`)) ? (JSON.parse(readFileSync(join(dirname(f), `${id}.utopia.json`), "utf8")) as UtopiaPackage) : undefined); // for `uses`

const given = process.argv.slice(2), args = given.filter((a) => existsSync(a));
let failed = given.length !== args.length;
for (const f of args.flatMap((a) => (statSync(a).isDirectory() ? files(a).filter((x) => /\.utopia\.json$/.test(x)) : [a]))) {
  let p: unknown;
  try {
    p = JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    console.log(`${f}\n  error: not JSON: ${(e as Error).message}`);
    failed = true;
    continue;
  }
  const errors = check(p);
  const warnings = errors.length ? [] : [...lint(p as UtopiaPackage, sibling(f)), ...(shape(p) ? [] : (shape.errors ?? []).map((e) => `schema ${e.instancePath || "/"}: ${e.message}`))];
  failed ||= errors.length > 0;
  console.log(`${f}: ${errors.length ? `${errors.length} errors` : "ok"}${warnings.length ? `, ${warnings.length} warnings` : ""}`);
  errors.forEach((e) => console.log(`  error: ${e}`));
  warnings.forEach((w) => console.log(`  warning: ${w}`));
}
if (!args.length) console.log("usage: utopia-check <file.utopia.json|dir>…");
process.exit(failed || !args.length ? 1 : 0);
