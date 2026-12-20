// Screen-reader audit without devices: the element tree of the 10 core apps at 390x844, findings by type. npm run a11y:audit [-- --url u] [--out dir]
// Not in the gate. Serve the web export first: node scripts/serve.mjs dist 8111
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { auditTree, FINDING_TYPES, openAndSnap } from "./lib/a11y-tree";
const a = process.argv.slice(2), opt = (k: string, d: string) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const url = opt("url", "http://localhost:8111"), out = opt("out", `${process.env.HOME}/.cache/utopia-shots/a11y-audit`);
export const CORE = ["notes", "my-day", "habits", "food", "money", "business-card", "daily-journal", "showcase", "discover", "home"];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const rows: string[][] = [["app", ...FINDING_TYPES, "total"]];
for (const id of CORE) {
  const { tree, png } = await openAndSnap(browser, url, id, [390, 844]), f = auditTree(tree);
  writeFileSync(`${out}/${id}.png`, png); writeFileSync(`${out}/${id}.tree.json`, JSON.stringify(tree, null, 1) + "\n"); writeFileSync(`${out}/${id}.findings.json`, JSON.stringify(f, null, 1) + "\n");
  rows.push([id, ...FINDING_TYPES.map((t) => String(f.filter((x) => x.type === t).length)), String(f.length)]);
}
await browser.close();
const wid = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
const table = rows.map((r) => r.map((x, c) => x.padEnd(wid[c])).join("  ")).join("\n");
writeFileSync(`${out}/table.txt`, table + "\n");
console.log(table);
