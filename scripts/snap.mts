// Headless snap: npm run snap -- <appId> [--size 390x844] [--out dir] [--url http://localhost:8111]
// Writes <appId>-<size>.png and <appId>-<size>.tree.json (schema: scripts/schemas/a11y-tree.schema.json). Serve the web export first: node scripts/serve.mjs dist 8111
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { openAndSnap } from "./lib/a11y-tree";
const a = process.argv.slice(2), opt = (k: string, d: string) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
const id = a.find((x, i) => !x.startsWith("--") && !(i > 0 && a[i - 1].startsWith("--")));
if (!id) { console.error("usage: npm run snap -- <appId> [--size 390x844] [--out dir] [--url u]"); process.exit(2); }
const size = opt("size", "390x844"), [w, h] = size.split("x").map(Number), out = opt("out", `${process.env.HOME}/.cache/utopia-shots/snap`);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const { tree, png } = await openAndSnap(browser, opt("url", "http://localhost:8111"), id, [w, h]);
await browser.close();
const base = `${out}/${id.replace(/\//g, "-")}-${size}`;
writeFileSync(`${base}.png`, png); writeFileSync(`${base}.tree.json`, JSON.stringify(tree, null, 1) + "\n");
console.log(`${base}.png\n${base}.tree.json`);
