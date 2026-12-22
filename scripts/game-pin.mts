// Pins a web game's mirrored files into its entry: `npx tsx scripts/game-pin.mts games/<id>` rewrites `files` (path, sha256, bytes) in games/<id>/entry.json
// from games/<id>/files/, then checks the entry. Run it after any change to the files; the publish refuses an entry that doesn't match (docs/guide/games.md).
import { readFileSync, writeFileSync } from "node:fs";
import { parseEntry } from "@utopia/spec/gameEntry";
import { pinFiles } from "./lib/games";

const dir = process.argv[2];
if (!dir) throw new Error("Usage: tsx scripts/game-pin.mts games/<id>");
const entry = { ...JSON.parse(readFileSync(`${dir}/entry.json`, "utf8")), files: pinFiles(`${dir}/files`) };
parseEntry(entry);
writeFileSync(`${dir}/entry.json`, `${JSON.stringify(entry, null, 2)}\n`);
console.log(`pinned ${entry.files.length} files in ${dir}/entry.json`);
