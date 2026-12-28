// The Mac app's signed list (ADR 0174, 0203): pages.yml's own step, run on a small build. The CDN in front of the site rewrites every *.html, so a listed page is served twice.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parse } from "yaml";

const step = (parse(readFileSync(".github/workflows/pages.yml", "utf8")).jobs.deploy.steps as { name?: string; run?: string }[]).find((s) => s.name === "The Mac app's signed list")!.run!;
let dir = "";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const page = { "index.html": "<html>a</html>", "embed.html": "<html>b</html>", "sw.js": "const FILES = [];" };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "maclist-"));
  mkdirSync(join(dir, "dist")); mkdirSync(join(dir, ".updates"));
  for (const [n, text] of Object.entries(page)) writeFileSync(join(dir, "dist", n), text);
  const files = Object.fromEntries(Object.entries(page).map(([n, text]) => [n, { size: text.length, sha256: sha(text) }]));
  writeFileSync(join(dir, ".updates/site.json"), JSON.stringify({ body: Buffer.from(JSON.stringify({ files })).toString("base64") }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const run = () => execFileSync("bash", ["-c", step], { cwd: dir, encoding: "utf8" });

it("a fitting list goes online with a copy of each page under a name the CDN leaves alone, the one the Mac app asks for", () => {
  run();
  expect(existsSync(join(dir, "dist/site.json"))).toBe(true);
  for (const n of ["index.html", "embed.html"] as const) expect(readFileSync(join(dir, "dist", `${n}.${sha(page[n]).slice(0, 12)}.bin`), "utf8")).toBe(page[n]);
  expect(readdirSync(join(dir, "dist")).filter((f) => f.endsWith(".bin"))).toHaveLength(2);
  expect(readFileSync("desktop/mac/site.swift", "utf8")).toContain('path.hasSuffix(".html") ? "\\(path).\\(f.sha256.prefix(12)).bin"');
});

it("a list of another build stays out, and says so", () => {
  writeFileSync(join(dir, "dist/index.html"), "<html>z</html>");
  expect(run()).toMatch(/::warning::site\.json left out: 1 listed files/);
  expect(existsSync(join(dir, "dist/site.json"))).toBe(false);
});
