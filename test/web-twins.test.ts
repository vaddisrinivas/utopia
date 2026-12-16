// The web build picks X.web.ts(x) over X.ts(x) (vitest resolves the same way: vitest.config.mts puts .web.* first). Bundled.web.ts missing PRESET_BASE froze Create on web
// while every test passed on the phone file; this checks the whole class: a web twin exports every value its native twin exports. (ADR 0059, lane L04)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const names = (src: string): Set<string> => {
  const out = new Set<string>(), code = src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  for (const m of code.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|var|function\*?|class|enum|abstract class)\s+([A-Za-z_$][\w$]*)/gm)) out.add(m[1]);
  for (const m of code.matchAll(/^export\s*(type\s*)?\{([^}]*)\}(?:\s*from)?/gm)) if (!m[1]) for (const part of m[2].split(",")) { const n = part.trim(); if (n && !n.startsWith("type ")) out.add(n.split(/\s+as\s+/).pop()!.trim()); }
  if (/^export\s+default\b/m.test(code)) out.add("default");
  return out;
};
const twins = execFileSync("git", ["ls-files", "*.web.ts", "*.web.tsx"], { encoding: "utf8" }).split("\n").filter(Boolean)
  .map((web) => [web, web.replace(/\.web(\.tsx?)$/, "$1")]).filter(([, native]) => existsSync(native));

it("finds the web twins", () => expect(twins.length).toBeGreaterThanOrEqual(10));
it("every web twin exports every value its native twin exports", () => {
  const missing = twins.flatMap(([web, native]) => {
    const src = readFileSync(native, "utf8");
    if (/^export\s+\*/m.test(src) || /^export\s+\*/m.test(readFileSync(web, "utf8"))) return []; // re-exports: not readable here
    const have = names(readFileSync(web, "utf8"));
    return [...names(src)].filter((n) => !have.has(n)).map((n) => `${web} lacks ${n} (from ${native})`);
  });
  expect(missing).toEqual([]);
});
