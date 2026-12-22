#!/usr/bin/env -S npx tsx
// npx tsx packages/forge/sdk/bin/decompile.mts app.utopia.json > app.ts   (the SDK source for an existing app file)
import { readFileSync } from "node:fs";
import { decompile } from "../src/decompile";
const f = process.argv[2];
if (!f) { console.error("usage: decompile.mts <app.utopia.json> [import-path]"); process.exit(2); }
process.stdout.write(decompile(JSON.parse(readFileSync(f, "utf8")), process.argv[3]));
