// A screen's actions run at the data model's root, so what was tapped is read from /$event: a relative path there reads nothing.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const relative = (x: unknown, out: string[]): string[] => {
  if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (k === "@path" && typeof v === "string" && !v.startsWith("/")) out.push(v); else relative(v, out); }
  return out;
};
it("no system app's action reads a relative path", () => {
  const bad = readdirSync("apps/system").filter((f) => f.endsWith(".json")).flatMap((f) => Object.entries(JSON.parse(readFileSync(`apps/system/${f}`, "utf8")).utopia.actions ?? {}).flatMap(([n, a]) => relative(a, []).map((p) => `${f} ${n}: ${p}`)));
  expect(bad).toEqual([]);
});
