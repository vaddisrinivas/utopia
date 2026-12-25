// The Notes body editor is a static page (public/editor/index.html, built by `npm run build:editor`, gitignored). A deploy that skips the build serves the SPA's 404 page in the editor iframe,
// whose CSP then refuses the bridge's eval, and a note shows a title and no body. Every web export must build the editor first, and pwa.mjs must refuse a dist without it.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EditorToApp } from "@utopia/editor/contract";

const wf = ".github/workflows";
describe("web deploys build the editor", () => {
  for (const f of readdirSync(wf).filter((n) => n.endsWith(".yml"))) {
    const lines = readFileSync(join(wf, f), "utf8").split("\n");
    lines.forEach((l, i) => {
      if (!/expo export -p web/.test(l) || /review\/web-debug/.test(l)) return; // the debug export follows `npm run build:web` in the same job
      it(`${f}:${i + 1} runs build:editor (or build:web) before expo export`, () => expect(/build:(editor|web)/.test(l.split("expo export")[0])).toBe(true));
    });
  }
  it("pwa.mjs fails a dist with no editor page", () => {
    const d = mkdtempSync(join(tmpdir(), "pwa-"));
    mkdirSync(join(d, "_expo")); mkdirSync(join(d, "assets"));
    writeFileSync(join(d, "index.html"), "<html><head></head><body></body></html>"); writeFileSync(join(d, "sw.js"), 'const FILES = []; "utopia-dev"');
    expect(() => execFileSync(process.execPath, ["scripts/pwa.mjs", d], { stdio: "pipe" })).toThrow(/build:editor/);
    mkdirSync(join(d, "editor")); writeFileSync(join(d, "editor/index.html"), "");
    expect(() => execFileSync(process.execPath, ["scripts/pwa.mjs", d], { stdio: "pipe" })).toThrow(/embed\.html/);
  });
  it("build:editor, which every deploy path runs, writes the Embed frame too (REL-1)", () => expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["build:editor"]).toContain("scripts/embed-build.mts"));
});
describe("editor to app messages", () => {
  it("accepts the five shapes of protocol v1 and refuses the rest", () => {
    expect(EditorToApp.safeParse({ v: 1, t: "ready" }).success).toBe(true);
    expect(EditorToApp.safeParse({ v: 1, t: "change", blocks: [{ id: "a", type: "paragraph" }] }).success).toBe(true);
    expect(EditorToApp.safeParse({ v: 1, t: "open", id: "p1" }).success).toBe(true);
    expect(EditorToApp.safeParse({ v: 1, t: "edge", dir: "next" }).success).toBe(true);
    expect(EditorToApp.safeParse({ v: 1, t: "height", px: 120 }).success).toBe(true);
    expect(EditorToApp.safeParse({ v: 1, t: "edge", dir: "up" }).success).toBe(false);
    expect(EditorToApp.safeParse({ v: 1, t: "height", px: "tall" }).success).toBe(false);
    expect(EditorToApp.safeParse({ v: 2, t: "ready" }).success).toBe(false);
    expect(EditorToApp.safeParse({ t: "other" }).success).toBe(false);
  });
});
