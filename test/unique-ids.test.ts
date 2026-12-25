// @no-shell
// PROOF-N2: two components with one id in a surface: the last one wins and the other is never drawn (family apps lost their "pick person" button).
import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const doubled = (o: unknown, out: string[]): string[] => {
  if (Array.isArray(o)) for (const v of o) doubled(v, out);
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
    if (k === "components" && Array.isArray(v)) { const seen = new Set<string>(); for (const c of v as { id?: string }[]) if (c?.id) { if (seen.has(c.id)) out.push(c.id); seen.add(c.id); } }
    doubled(v, out);
  }
  return out;
};

it("no app, template or app spec has two components with one id in a surface", () => {
  const files = globSync(["apps/**/*.utopia.json", "specs/**/*.json"]);
  expect(files.length).toBeGreaterThan(100);
  expect(files.flatMap((f) => doubled(JSON.parse(readFileSync(f, "utf8")), []).map((id) => `${f}: ${id}`))).toEqual([]);
});
