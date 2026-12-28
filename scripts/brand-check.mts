// npm run brand:check — nothing in the code names the app's identity except brand.json (docs/guide/fork.md).
// Looks through code and config for brand.json's id, Mac id, domain, repo and "<scheme>://" (outside comments) and fails on any.
// A fork runs it after changing brand.json (and CI on every push) to catch a place that would still ship as someone else's app.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { appIds, missingApps, type BundleApps } from "./bundle-apps.mts";

const b = JSON.parse(readFileSync("brand.json", "utf8")) as { id: string; macId: string; domain: string; repo: string; scheme: string; bundle?: BundleApps };
const CODE = /\.(m?ts|tsx|m?js|json|swift|sh|ya?ml|kt|java|gradle|plist|xml)$/;
const SKIP = [/^brand\.json$/, /^docs\//, /^test\//, /^apps\//, /^specs\/apps\//, /^bootstrap\//, /^templates\//, /^contracts\/goldens\/app\.file\//, /^packages\/spec\/goldens\//, /^games\//, /^catalog\//, /^public\/catalog\//, /^packages\/tools\//, /\.gen\.ts$/, /^package-lock\.json$/, /^contracts\/index\.json$/, /^contracts\/goldens\/build\.brand\//, /^scripts\/brand-check\.mts$/, /^graphify-out\//];
const needles = [b.id, b.macId, b.domain, b.repo, `${b.scheme}://`].filter(Boolean);
const comment = (line: string) => /^\s*(\/\/|\*|\/\*|#|<!--)/.test(line);

const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter((f) => CODE.test(f) && !SKIP.some((r) => r.test(f)));
const hits: string[] = [];
const missing = missingApps(b.bundle, appIds());
if (missing.length) {
  console.error(`brand:check: brand.json names apps that are not in apps/:\n${missing.join("\n")}`);
  process.exit(1);
}
for (const f of files) {
  let text: string;
  try {
    text = readFileSync(f, "utf8");
  } catch {
    continue;
  }
  text.split("\n").forEach((line, i) => {
    if (comment(line)) return;
    const code = line.replace(/\s\/\/ .*$/, ""); // a trailing comment explains; it doesn't ship
    for (const n of needles) if (code.includes(n)) hits.push(`${f}:${i + 1}: "${n}"`);
  });
}
if (hits.length) {
  console.error(`brand:check: ${hits.length} place(s) name the app outside brand.json. Read it from brand.json (@utopia/util/brand in the app):\n${hits.join("\n")}`);
  process.exit(1);
}
console.log(`brand:check: ${files.length} files, nothing names the app outside brand.json`);
