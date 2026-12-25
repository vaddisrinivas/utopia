// @no-shell
// Hash parity of apps/ vs the apps repo (scripts/apps-parity.mts): hermetic temp dirs, no live repos.
// @ts-expect-error tsx-only script path
import { parity } from "../scripts/apps-parity.mts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const roots: string[] = [];
const tree = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "apps-parity-"));
  roots.push(root);
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(join(root, f, ".."), { recursive: true });
    writeFileSync(join(root, f), body);
  }
  return root;
};
afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

describe("apps parity", () => {
  it("counts same, differ, only-here and only-there, recursing into subfolders", () => {
    const here = tree({ "a.utopia.json": "1", "b.utopia.json": "2", "system/s.utopia.json": "s", "only.json": "x" });
    const there = tree({ "a.utopia.json": "1", "b.utopia.json": "changed", "system/s.utopia.json": "s", "gone.json": "y" });
    expect(parity(here, there)).toEqual({ same: 2, differ: 1, onlyHere: ["only.json"], onlyThere: ["gone.json"] });
  });

  it("treats a missing folder as empty and writes nothing", () => {
    const here = tree({ "a.utopia.json": "1" });
    expect(parity(here, join(here, "no-such-dir"))).toEqual({ same: 0, differ: 0, onlyHere: ["a.utopia.json"], onlyThere: [] });
  });

  it("a published copy (signed, tests left out) of the same app is the same (AUDIT285-23)", () => {
    const here = tree({ "a.utopia.json": JSON.stringify({ name: "A", tests: [1] }) });
    const there = tree({ "a.utopia.json": JSON.stringify({ name: "A", signature: { sig: "x" } }, null, 2) });
    expect(parity(here, there)).toEqual({ same: 1, differ: 0, onlyHere: [], onlyThere: [] });
  });
});
