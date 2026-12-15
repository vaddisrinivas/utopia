// packs.json for a published catalog (scripts/publish.mts): the checked packs from packs/, beside index.json.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { catalogPacks } from "../packages/device/pack";

/** Writes `<out>/packs.json` from `<src>/*.pack.json`, keeping only apps in `have` (the published ids). Returns what was skipped and why. */
export function writePacks(src: string, out: string, have: Set<string>) {
  const files = existsSync(src) ? readdirSync(src).filter((f) => f.endsWith(".pack.json")).sort().map((f): [string, string] => [f, readFileSync(`${src}/${f}`, "utf8")]) : [];
  const { packs, notes } = catalogPacks(files, have);
  writeFileSync(`${out}/packs.json`, JSON.stringify({ count: packs.length, packs }));
  return { packs, notes };
}
