// Turn near-duplicate apps into presets of one base app, losslessly.
//   npx tsx scripts/presets.mts make <base-id> <variant-id>...   writes apps/presets/<variant>.preset.json, removes apps/<variant>.utopia.json,
//                                                                 and records the original's hash in test/fixtures/preset-originals.json
//   npx tsx scripts/presets.mts check                            every preset expands to exactly the file it replaced (hash), and to a valid app
// The hash is of the original file's exact JSON (key order too, which the screens print), so "nothing was lost" stays provable after the original is gone.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { canonical, expand, presetOf } from "../packages/runtime/presets";
import type { UtopiaPackage } from "../packages/runtime/package";
import { fullFiles, presetFiles } from "./lib/catalog";

const HASHES = "test/fixtures/preset-originals.json";
const sha = (p: unknown) => createHash("sha256").update(JSON.stringify({ ...(p as object), $schema: undefined })) /* the stamp is no part of the app */.digest("hex");
const read = (): Record<string, string> => (existsSync(HASHES) ? JSON.parse(readFileSync(HASHES, "utf8")) : {});
const [cmd, ...args] = process.argv.slice(2);

if (cmd === "make") {
  const [baseId, ...variants] = args, hashes = read();
  const load = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")) as UtopiaPackage;
  const base = load(baseId);
  for (const id of variants) {
    const v = load(id), preset = presetOf(base, v);
    if (sha(expand(base, preset)) !== sha(v)) throw new Error(`${id}: the preset does not reproduce the file`);
    hashes[id] = sha(v);
    writeFileSync(`apps/presets/${id}.preset.json`, JSON.stringify(preset));
    rmSync(`apps/${id}.utopia.json`);
    console.log(`${id}: ${JSON.stringify(v).length} → ${JSON.stringify(preset).length} bytes (${preset.patch.length} changes)`);
  }
  writeFileSync(HASHES, JSON.stringify(Object.fromEntries(Object.entries(hashes).sort()), null, 1) + "\n");
} else if (cmd === "check") {
  const hashes = read(), by = new Map(fullFiles().map((f) => [f.id, f.pkg]));
  let bad = 0;
  for (const { id, preset } of presetFiles()) {
    const base = by.get(preset.extends), got = base && expand(base, preset);
    if (!got || got.utopia.id !== id || sha(got) !== hashes[id]) { console.log(`${id}: does not match what it replaced`); bad++; }
  }
  process.exit(bad ? 1 : 0);
} else console.log("make <base> <variant>... | check");
