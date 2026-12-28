import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { coreUp, edges, measure, sccs, utilCopies } from "../scripts/pkg-graph.mjs";

function tree(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "pkg-graph-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
}

describe("pkg-graph", () => {
  it("finds a package cycle from real imports and ignores tests", () => {
    const root = tree({
      "packages/a/x.ts": 'import { b } from "../b/y";',
      "packages/b/y.ts": 'export const b = 1; import("../c/z");',
      "packages/c/z.ts": 'import "../a/x";',
      "packages/d/w.ts": 'import "../a/x";',
      "packages/a/x.test.ts": 'import "../d/w";',
    });
    expect(sccs(edges(root))).toEqual([["a", "b", "c"]]);
  });

  it("reports no cycle for a DAG", () => {
    const root = tree({ "packages/a/x.ts": 'import "../b/y";', "packages/b/y.ts": "export {};" });
    expect(sccs(edges(root))).toEqual([]);
  });

  it("every packages/* dir with sources is a workspace and manifests match imports", () => {
    const root = join(__dirname, "..");
    const map = edges(root);
    for (const d of readdirSync(join(root, "packages"), { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const mp = join(root, "packages", d.name, "package.json");
      expect(existsSync(mp), d.name).toBe(true);
      const m = JSON.parse(readFileSync(mp, "utf8"));
      expect(m.name).toBe(`@utopia/${d.name}`);
      if (m.version !== "0.0.0") continue; // spec, tools: own published manifests
      for (const t of map.get(d.name)?.keys() ?? []) {
        if (t === "src" || !existsSync(join(root, "packages", t, "package.json"))) continue;
        expect(m.dependencies?.[`@utopia/${t}`], `${d.name} -> ${t}`).toBeDefined();
      }
      for (const dep of Object.keys(m.dependencies ?? {}).filter((k) => k.startsWith("@utopia/"))) {
        expect(map.get(d.name)?.has(dep.slice(8)), `${d.name} declares unused ${dep}`).toBe(true);
      }
    }
  });

  it("ratchet: cycles, src imports and relative cross-package imports may only fall", () => {
    const root = join(__dirname, "..");
    const base = JSON.parse(readFileSync(join(root, "scripts/pkg-graph-baseline.json"), "utf8"));
    const now = measure(root);
    expect(now.cycleNodes, "packages in a cycle").toBeLessThanOrEqual(base.cycleNodes);
    expect(now.relCross, "relative imports across packages (bypass exports)").toBeLessThanOrEqual(base.relCross);
    for (const [p, n] of Object.entries(now.srcImports)) {
      expect(n, `${p} imports src/**`).toBeLessThanOrEqual(base.srcImports[p] ?? 0);
    }
  });

  it("the car is a part of its own (src/parts/car, ADR 0209): who names it, and who reads what a car says of the screen", () => {
    const root = join(__dirname, ".."), files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "packages/**/*.ts", "packages/**/*.tsx", "src/**/*.ts", "src/**/*.tsx"], { cwd: root, encoding: "utf8" }).split("\n").filter((f) => f && existsSync(join(root, f)));
    const naming = (what: RegExp) => files.filter((f) => [...readFileSync(join(root, f), "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].some((m) => what.test(m[1]))).sort();
    expect(naming(/(^|\/)parts\/car(\/|$)/)).toEqual(["src/shell/sys/modes.ts", "src/shell/sys/registry.ts", "src/shell/voice.ts"]);
    expect(naming(/(@utopia\/native|^\.)\/car$/)).toEqual(["packages/kit/components/Collection.tsx", "src/app/_layout.tsx", "src/parts/car/index.ts", "src/shell/bootstrap.ts"]); // packages/native/car.ts: what the car says of this screen
  });

  it("ratchet (ADR 0110): core files import nothing above them, per target, may only fall", () => {
    const root = join(__dirname, "..");
    const base = JSON.parse(readFileSync(join(root, "scripts/pkg-graph-baseline.json"), "utf8")).coreUp;
    for (const [t, n] of Object.entries(coreUp(root))) expect(n, `core imports ${t}`).toBeLessThanOrEqual(base[t] ?? 0);
  });

  it("coreUp counts imports of packages that depend on core (transitively), src/shell and apps; ignores below-core packages and tests", () => {
    const root = tree({
      "packages/core/a.ts": 'import "../kit/k";import "@utopia/wrap/x";import "@utopia/blocks/x";import "../util/u";import "../../src/shell/s";',
      "packages/core/a.test.ts": 'import "../kit/k";',
      "packages/kit/package.json": '{"dependencies":{"@utopia/core":"*"}}',
      "packages/wrap/package.json": '{"dependencies":{"@utopia/kit":"*"}}',
      "packages/blocks/package.json": '{"dependencies":{"@utopia/util":"*"}}',
      "packages/util/package.json": "{}",
      "packages/core/package.json": '{"dependencies":{"@utopia/blocks":"*"}}',
    });
    expect(coreUp(root)).toEqual({ "packages/kit": 1, "packages/wrap": 1, "src/shell": 1 });
  });

  it("no cross-package relative import in a fresh tree: only the package name is public", () => {
    const root = tree({ "packages/a/x.ts": 'import "../b/y";import "@utopia/b/y";', "packages/b/y.ts": "export {};", "packages/b/package.json": "{}" });
    expect([...edges(root, { rel: true }).get("a")!]).toEqual([["b", 1]]);
    expect([...edges(root).get("a")!]).toEqual([["b", 2]]);
  });
});

describe("util guard (ADR 0111 clause 4)", () => {
  const util = { "packages/util/obj.ts": "export const isObj = (v: unknown) => !!v;\nexport const ls = () => 1;", "packages/util/package.json": "{}" };
  it("fails on a local copy, a same-name export and a sibling import of a util helper", () => {
    const root = tree({ ...util, "packages/a/x.ts": 'const isObj = (v: unknown) => !!v;\nexport const ls = () => 2;\nexport function g() {}', "packages/b/y.ts": 'import { isObj } from "@utopia/a/x";import { ok } from "@utopia/util/obj";' });
    expect(utilCopies(root)).toEqual({ exports: 1, locals: 1, siblingImports: 1 });
  });
  it("the current tree stays within its baseline", () => {
    const root = join(__dirname, "..");
    const base = JSON.parse(readFileSync(join(root, "scripts/pkg-graph-baseline.json"), "utf8")).utilCopies;
    for (const [rule, n] of Object.entries(utilCopies(root))) expect(n, `util copies: ${rule}`).toBeLessThanOrEqual(base[rule]);
  });
  it("removing a copy lowers the count; util's own definitions and tests never count", () => {
    const root = tree({ ...util, "packages/a/x.ts": "export const ok = 1;", "packages/a/x.test.ts": "const isObj = 1;" });
    expect(utilCopies(root)).toEqual({ exports: 0, locals: 0, siblingImports: 0 });
  });
});
