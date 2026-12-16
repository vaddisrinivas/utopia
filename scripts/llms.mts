// AI-readable web build (RELEASE-2.7 §16): `tsx scripts/llms.mts [dist=dist]` writes dist/llms.txt (what Utopia is, docs, every app one line) and
// dist/skills/<app>/SKILL.md (a skill file per app: what it holds and can do). Read from the app files in apps/; no person's data is involved.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describeApp, llmsTxt, skillFile } from "../packages/ai/readable";
import { parsePackage } from "../packages/runtime/package";

const dist = process.argv[2] ?? "dist", brand = JSON.parse(readFileSync("brand.json", "utf8")) as { name: string; domain?: string };
const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort().flatMap((f) => {
  try { return [parsePackage(JSON.parse(readFileSync(join("apps", f), "utf8")))]; } catch { return []; }
});
mkdirSync(dist, { recursive: true });
const cards = apps.map((p) => describeApp(p, Object.keys(p.utopia.actions ?? {}).map((action) => ({ app: p.utopia.id, appName: p.name, action, name: action.replace(/[-_]/g, " "), args: [] }))));
for (const c of cards) { mkdirSync(join(dist, "skills", c.id), { recursive: true }); writeFileSync(join(dist, "skills", c.id, "SKILL.md"), skillFile(c)); }
writeFileSync(join(dist, "llms.txt"), llmsTxt({ name: brand.name, base: brand.domain ? `https://${brand.domain}` : "", summary: `${brand.name} is a private, on-device app platform: small JSON apps that keep your data on your devices, run on phone, desktop, web, watch and TV, and can be driven by an AI assistant or an outside agent over MCP with grants. Per-app skill files are at /skills/<app>/SKILL.md.`, apps: cards.map((c) => ({ id: c.id, name: c.name, about: c.about })) }));
console.log(`llms.txt: ${cards.length} apps, ${cards.length} skill files in ${dist}`);
