import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { measure, over, startupScripts, type Sizes } from "../scripts/bundle-check.mts";
import budget from "../scripts/bundle-budgets.json";

// ADR 0063: what a visit downloads before Home draws has a ceiling, and the libraries one feature uses stay out of it. Needs a web build (`npm run build:web`); with none the checks are skipped (CI builds first).
const js = "dist/_expo/static/js/web";
// Asserted, not skipped: a missing build is a failure. The shards exclude this file (ci.yml); the coverage job and nightly build dist first.
if (!existsSync("dist/index.html")) throw new Error("build first: npm run build:web (dist/index.html is missing)");
describe("startup bundle", () => {
  // what index.html loads before Home draws: Expo names these after package.json's main (index-*, once entry-*) and splits off __common-*, so no name is assumed
  const entry = () => [...readFileSync("dist/index.html", "utf8").matchAll(/src="[^"]*(_expo\/static\/js\/web\/[^"]+\.js)"/g)].map((m) => readFileSync(`dist/${m[1]}`, "utf8")).join("\n");
  it("stays inside scripts/bundle-budgets.json", () => expect(over(measure("dist"), budget as Sizes)).toEqual([]));
  it("keeps ical.js, the tools list and the starter apps out of the entry JS (BLAZE2): each is its own chunk", () => {
    const e = entry(), files = readdirSync(js);
    expect(e).not.toContain("vtimezone"); // ical.js
    expect(e).not.toContain("Make all letters capitals"); // packages/tools/list.json
    expect(["ical-", "starters-"].every((p) => files.some((f) => f.startsWith(p)))).toBe(true);
    expect(files.some((f) => f.startsWith("register-") && readFileSync(`${js}/${f}`, "utf8").includes("Make all letters capitals"))).toBe(true);
  });
  it("keeps the entry chunk under its ceiling", () => {
    const run: string[] = startupScripts(readFileSync("dist/index.html", "utf8")); // what runs at start: not the text/lazy shared chunk
    expect(run.some((f) => /^(index|entry)-/.test(f))).toBe(true);
    expect(run.map((f) => readFileSync(`${js}/${f}`, "utf8")).join("\n").length / 1024 / 1024).toBeLessThan(9);
  }); // owner 2026-12-15: 8.57 MiB raw after 2.7; gzip start-up budget (2700 KB) is the real gate
  it("loads barcode encoders (bwip-js) and FIT files when used, not at start", () => {
    expect(entry()).not.toContain("bwipp_auspost");
    expect(readdirSync(js).some((f) => f.startsWith("bwip-js-")) && readdirSync(js).some((f) => f.startsWith("fit-parser-"))).toBe(true);
  });
  it("loads the Notion bridge at the first button of Settings › Notion, not at start", () => {
    expect(entry()).not.toContain("Before a Notion import"); // packages/import/notionBridge.ts, which brings the interface and the converters
    expect(readdirSync(js).some((f) => f.startsWith("notionBridge-"))).toBe(true);
  });
  it("keeps app JSON out of the entry JS: only the names in scripts/bundled-apps.json (a list that only shrinks; owner target 3); every system app but Home, its layout and Navigation is its own chunk (PERF3)", () => {
    const found = new Set([...entry().matchAll(/spec:"2",name:"([^"]+)"/g)].map((m) => m[1]));
    const allowed = new Set((JSON.parse(readFileSync("scripts/bundled-apps.json", "utf8")) as { names: string[] }).names);
    expect([...found].filter((n) => !allowed.has(n))).toEqual([]);
  });
  it("paints before any script: the page has its own colour and a mark", () => {
    const html = readFileSync("dist/index.html", "utf8");
    expect(html).toContain('id="splash"');
    expect(html).toMatch(/<style>html,body\{background:#0b0f17\}/);
  });
});
