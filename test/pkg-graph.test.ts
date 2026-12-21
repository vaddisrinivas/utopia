import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { edges, measure, sccs } from "../scripts/pkg-graph.mjs";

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

  it("no cross-package relative import in a fresh tree: only the package name is public", () => {
    const root = tree({ "packages/a/x.ts": 'import "../b/y";import "@utopia/b/y";', "packages/b/y.ts": "export {};", "packages/b/package.json": "{}" });
    expect([...edges(root, { rel: true }).get("a")!]).toEqual([["b", 1]]);
    expect([...edges(root).get("a")!]).toEqual([["b", 2]]);
  });
});
