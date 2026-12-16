import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { measure, over, type Sizes } from "../scripts/bundle-check.mts";
import budget from "../scripts/bundle-budgets.json";

// ADR 0063: what a visit downloads before Home draws has a ceiling, and the libraries one feature uses stay out of it. Needs a web build (`npm run build:web`); with none the checks are skipped (CI builds first).
const js = "dist/_expo/static/js/web";
describe.skipIf(!existsSync("dist/index.html"))("startup bundle", () => {
  const entry = () => readFileSync(`${js}/${readdirSync(js).find((f) => f.startsWith("entry-"))!}`, "utf8");
  it("stays inside scripts/bundle-budgets.json", () => expect(over(measure("dist"), budget as Sizes)).toEqual([]));
  it("keeps the entry chunk under its ceiling", () => expect(entry().length / 1024 / 1024).toBeLessThan(9)); // owner 2026-12-15: 8.57 MiB raw after 2.7; gzip start-up budget (2700 KB) is the real gate
  it("loads barcode encoders (bwip-js) and FIT files when used, not at start", () => {
    expect(entry()).not.toContain("bwipp_auspost");
    expect(readdirSync(js).some((f) => f.startsWith("bwip-js-")) && readdirSync(js).some((f) => f.startsWith("fit-parser-"))).toBe(true);
  });
  it("paints before any script: the page has its own colour and a mark", () => {
    const html = readFileSync("dist/index.html", "utf8");
    expect(html).toContain('id="boot"');
    expect(html).toMatch(/<style>html,body\{background:#0b0f17\}/);
  });
});
