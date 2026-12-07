// Publish every app to a folder: the apps repo (tsx scripts/publish.mts ../utopia-apps [--push]) or the web build's catalog (public/catalog).
// Writes signed apps/<id>.utopia.json, a light index.json for Discover (full apps download on Get) and a README,
// then commits. --push pushes only when the GitHub remote is private.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { check, type UtopiaPackage } from "../src/utopia/package";
import { fingerprint, keygen, rev as revOf, sign } from "../src/utopia/sign";

const [dir = "../utopia-apps"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const push = process.argv.includes("--push");
if (!existsSync(".utopia-key")) writeFileSync(".utopia-key", keygen().secret, { mode: 0o600 });
const secret = readFileSync(".utopia-key", "utf8").trim();
const sh = (cmd: string) => execSync(cmd, { cwd: dir, encoding: "utf8" }).trim();

rmSync(`${dir}/apps`, { recursive: true, force: true });
mkdirSync(`${dir}/apps`, { recursive: true });
const index: object[] = [];
let key = "";
for (const f of readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort()) {
  const pkg = JSON.parse(readFileSync(`apps/${f}`, "utf8")) as UtopiaPackage;
  if (check(pkg).length) continue;
  pkg.utopia.rev = revOf(pkg);
  const signed = sign(pkg, secret);
  key = signed.signature!.key;
  writeFileSync(`${dir}/apps/${pkg.utopia.id}.utopia.json`, JSON.stringify(signed));
  const { id, icon, color, rev, permissions } = pkg.utopia;
  index.push({ name: pkg.name, description: pkg.description, utopia: { v: 1, id, icon, color, rev, permissions }, url: `apps/${id}.utopia.json` });
}
writeFileSync(`${dir}/index.json`, JSON.stringify({ name: "Utopia apps", publisher: fingerprint(key), count: index.length, apps: index }));
const rows = (index as { name: string; description: string; utopia: { id: string; icon?: string } }[]).map((a) => `| ${a.utopia.icon ?? ""} | **${a.name}** | ${a.description.replace(/\|/g, "/")} |`);
writeFileSync(`${dir}/README.md`, `# Utopia apps

**${index.length} apps.** Each is one signed JSON file that runs in Utopia on phones, tablets and the web. They're described, not coded, and carry no code.

**Get them:** in Utopia open Settings, go to App sources and add \`https://raw.githubusercontent.com/vaddisrinivas/utopia/apps/index.json\` (or this folder's own \`index.json\` URL). Every app shows up in Discover, and updates arrive on their own.
**Make one:** describe it in Utopia ("✨ Make it"), or write a spec and forge it.
**Trust:** every file is signed by publisher \`${fingerprint(key)}\`. Devices pin that key per app and refuse tampered or re-signed copies.

| | App | What it does |
|---|---|---|
${rows.join("\n")}
`);

if (existsSync(`${dir}/.git`)) { // the apps repo commits; a build folder (public/catalog) doesn't
  sh("git add -A");
  if (sh("git status --porcelain")) sh(`git commit -q -m "Publish ${index.length} apps"`);
}
console.log(`published ${index.length} apps as ${fingerprint(key)} → ${dir}`);
if (push) {
  if (sh("gh repo view --json isPrivate -q .isPrivate") !== "true") throw new Error("Refusing to push: the remote isn't a private repo");
  sh("git push -q -u origin main");
  console.log("pushed");
}
