// AUDIT285-36: the workflows only run on GitHub, so what they name in the repo is checked here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("every script and import path a workflow names exists, and every npm script is declared", () => {
  const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts, missing: string[] = [];
  for (const f of readdirSync(".github/workflows")) {
    const s = readFileSync(`.github/workflows/${f}`, "utf8");
    for (const [, n] of s.matchAll(/npm run (?:-s )?([\w:-]+)/g)) if (!scripts[n]) missing.push(`${f}: npm run ${n}`);
    for (const [, p] of s.matchAll(/from "\.\/(packages\/[\w/-]+)"/g)) if (!existsSync(`${p}.ts`) && !existsSync(`${p}/index.ts`)) missing.push(`${f}: ${p}`);
  }
  expect(missing).toEqual([]);
});
