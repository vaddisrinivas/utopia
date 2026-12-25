// Run on a built web folder before it is published: `tsx scripts/check-publisher.mts dist`. Every app list and app file in it must be signed by the pinned publisher
// (packages/runtime/toolcatalog.json): installed apps refuse another key, so a build signed with a throwaway one would leave every app on its old file.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fingerprint, verify } from "@utopia/spec/sign";

const [dist = "dist", key = (JSON.parse(readFileSync("packages/runtime/toolcatalog.json", "utf8")) as { key: string }).key] = process.argv.slice(2);
const files = ["catalog", "catalog-games"].flatMap((c) => {
  const root = join(dist, c);
  return existsSync(root) ? (readdirSync(root, { recursive: true }) as string[]).filter((f) => /(^index\.json|\.utopia\.json|[/\\]entry\.json)$/.test(f) && !/[/\\]files[/\\]/.test(f)).map((f) => join(root, f)) : [];
});
if (existsSync(join(dist, "toolpack/index.json"))) files.push(join(dist, "toolpack/index.json"));
const bad = files.filter((f) => verify(JSON.parse(readFileSync(f, "utf8"))) !== key);
if (!existsSync(join(dist, "catalog/index.json"))) bad.push(`${join(dist, "catalog/index.json")} (missing)`);
if (bad.length) {
  console.error(`::error::${bad.length} file(s) not signed by the pinned publisher ${fingerprint(key)}:\n${bad.slice(0, 20).join("\n")}`);
  process.exit(1);
}
console.log(`publisher: ${files.length} files signed by ${fingerprint(key)}`);
