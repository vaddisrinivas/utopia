// @no-shell
// Docs and scripts stay in step: every npm script the docs name exists, and the generated known-limits page and README roadmap are current.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { stale as limitsStale } from "../scripts/known-limits.mts";
// @ts-expect-error tsx-only script path
import { stale as roadmapStale } from "../scripts/roadmap.mts";

const scripts = Object.keys((JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts);

/** The docs git tracks: private notes this machine keeps under docs/ (git-excluded) are not published, so they are not checked. */
const markdown = (dir: string): string[] => execFileSync("git", ["ls-files", "--", `${dir}/*.md`], { encoding: "utf8" }).split("\n").filter(Boolean);

describe("docs name real npm scripts", () => {
  const docs = [...markdown("docs"), "README.md", "CONTRIBUTING.md", "SECURITY.md", "SUPPORT.md", "GOVERNANCE.md"];
  it.each(docs)("%s", (file) => {
    const text = readFileSync(file, "utf8");
    for (const [, name] of text.matchAll(/npm run ([\w:.-]+)/g)) {
      expect(scripts, `${file} names "npm run ${name}", which is not in package.json`).toContain(name);
    }
  });
});

describe("generated pages are current", () => {
  it("docs/guide/known-limits.md matches docs/THREAT-MODEL.md (run: npx tsx scripts/known-limits.mts)", () => {
    expect(limitsStale()).toBe(false);
  });
  it("the README roadmap matches docs/roadmap.json (run: npx tsx scripts/roadmap.mts)", () => {
    expect(roadmapStale()).toBe(false);
  });
});

describe("decision records", () => {
  const STATUS = ["Accepted", "Deferred", "Proposed", "Superseded", "Rejected"];
  for (const f of readdirSync("docs/decisions").filter((f) => /^\d{4}-.*\.md$/.test(f))) {
    it(`${f} has a status line from the allowed list`, () => {
      const m = /^- Status: (\w+)/m.exec(readFileSync(join("docs/decisions", f), "utf8"));
      expect(m?.[1], `${f} needs "- Status: <${STATUS.join("|")}>"`).toBeDefined();
      expect(STATUS).toContain(m![1]);
    });
  }
});
