#!/usr/bin/env -S npx tsx
// npx tsx packages/forge/sdk/bin/build.mts app.ts > app.utopia.json   (the app file exports default `app({...})` or an `AppDef`)
// Compiles, then validates like utopia-check (errors go to stderr and exit 1; the JSON is printed only when it is valid). `--no-check` skips validation.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compile, problems, type AppDef } from "../src/index";
import { validateFile } from "../src/validate";
import { asLib } from "@utopia/spec/src/modules";

const args = process.argv.slice(2), skip = args.includes("--no-check"), file = args.find((a) => !a.startsWith("--"));
if (!file || !existsSync(file)) { console.error("usage: build.mts [--no-check] <app.ts> > app.utopia.json"); process.exit(2); }
const mod = await import(pathToFileURL(resolve(file)).href);
const def: AppDef = mod.default ?? mod.app;
if (!def?.screens) { console.error(`${file}: export default app({ ... })`); process.exit(2); }
const out = compile(def), dir = dirname(resolve(file));
const libs = readdirSync(dir).filter((x) => /\.lib\.json$/.test(x)).flatMap((x) => asLib(JSON.parse(readFileSync(join(dir, x), "utf8"))) ?? []);
const bad = skip ? [] : [...problems(def), ...validateFile(out as never, libs)];
if (bad.length) { bad.forEach((b) => console.error(`error: ${b}`)); process.exit(1); }
process.stdout.write(JSON.stringify(out, null, 1) + "\n");
