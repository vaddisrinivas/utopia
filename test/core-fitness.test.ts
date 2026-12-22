// CORE3: architecture ratchets for the frozen core. Ceilings live in test/core-fitness.json (one `why` each).
// Lowering a ceiling is free; raising one needs an owner-signed core-allow.yaml entry (docs/contributor/ownership.md).
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Ceil = { max: number; why: string };
const cfg = JSON.parse(readFileSync(new URL("./core-fitness.json", import.meta.url), "utf8")) as {
  lineLimit: number;
  fileLines: Record<string, number>;
  ceilings: Record<string, Ceil>;
};

const SINGLES = ["packages/util/brand.ts", "packages/util/brandErrors.ts", "app.config.ts", "packages/native/registry.ts"];
const DIRS = ["packages/core", "packages/a2ui", "src/app"];
const sh = (c: string) => execSync(c, { encoding: "utf8", maxBuffer: 1 << 26 });
const tracked = (...p: string[]) => sh(`git ls-files -- ${p.join(" ")}`).split("\n").filter(Boolean);
const isCode = (f: string) => /\.(ts|tsx)$/.test(f) && !/\.(test|gen)\.|\/__tests__\/|\.d\.ts$/.test(f);
const coreFiles = [...tracked(...DIRS), ...SINGLES].filter(isCode);
const text = new Map(coreFiles.map((f) => [f, readFileSync(f, "utf8")]));
const lines = (f: string) => text.get(f)!.split("\n").length - (text.get(f)!.endsWith("\n") ? 1 : 0);
const count = (files: string[], re: RegExp) => files.reduce((n, f) => n + text.get(f)!.split("\n").filter((l) => re.test(l)).length, 0);
const under = (d: string) => coreFiles.filter((f) => f.startsWith(d + "/"));

const IMPORT_SHELL = /(from\s+|import\(|require\()\s*["'](\.\.?\/)+([\w/.-]*\/)?shell\//;
const IMPORT_ANY = /(from\s+|import\(|require\()\s*["']([^"']+)["']/;
const STYLE_NUM = /\b(padding\w*|margin\w*|gap|rowGap|columnGap|fontSize|borderRadius|borderWidth|lineHeight|(min|max)?(height|width)|top|left|right|bottom)\s*:\s*-?\d/i;
const HEX = /["'`( ]#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const DOM = /\b(document|window|navigator|localStorage)\./;

describe("core fitness ratchets", () => {
  it("F1 no core file exceeds max(limit, its frozen size); files over the limit only shrink", () => {
    const bad = coreFiles
      .filter((f) => lines(f) > Math.max(cfg.lineLimit, cfg.fileLines[f] ?? 0))
      .map((f) => `${f}: ${lines(f)} > ${Math.max(cfg.lineLimit, cfg.fileLines[f] ?? 0)}`);
    expect(bad).toEqual([]);
  });
  it("F1b every frozen over-limit entry is still needed (lower or delete it as the file shrinks)", () => {
    const stale = Object.entries(cfg.fileLines).filter(([f, n]) => !text.has(f) || lines(f) < n).map(([f, n]) => `${f}: frozen ${n}, now ${text.has(f) ? lines(f) : "gone"}`);
    expect(stale).toEqual([]);
  });
  const measured: Record<string, () => number> = {
    shellImportsRenderer: () => count(under("packages/core"), IMPORT_SHELL),
    shellImportsApp: () => count(under("src/app"), IMPORT_SHELL),
    platformOS: () => count(coreFiles, /Platform\.OS/),
    styleNumbers: () => count([...under("packages/core"), ...under("src/app")].filter((f) => !/\/theme\.ts$/.test(f)), STYLE_NUM),
    hexColours: () => count([...under("packages/core"), ...under("src/app")].filter((f) => !/\/theme\.ts$/.test(f)), HEX),
    domAccessRenderer: () => count(under("packages/core").filter((f) => !/\.web\./.test(f)), DOM),
  };
  for (const [k, fn] of Object.entries(measured)) {
    it(`${k} stays at or under its ceiling`, () => {
      const c = cfg.ceilings[k];
      expect(c, `missing ceiling ${k}`).toBeDefined();
      expect(c.why.length).toBeGreaterThan(10);
      expect(fn()).toBeLessThanOrEqual(c.max);
    });
  }
  it("F3 a2ui imports only itself, packages/spec and node/npm packages", () => {
    const bad: string[] = [];
    for (const f of under("packages/a2ui"))
      for (const l of text.get(f)!.split("\n")) {
        const m = IMPORT_ANY.exec(l);
        if (!m) continue;
        const p = m[2];
        if (p.startsWith("./") || /^[^./]/.test(p)) continue; // own folder or an npm/node package
        if (/(^|\/)packages\/spec(\/|$)/.test(p.replace(/^(\.\.\/)+/, ""))) continue;
        bad.push(`${f}: ${p}`);
      }
    expect(bad).toEqual([]);
  });
  it("every ceiling in the data file is measured", () => {
    expect(Object.keys(cfg.ceilings).sort()).toEqual(Object.keys(measured).sort());
  });
});
