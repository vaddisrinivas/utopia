// The Learning Lab home tiles get the screen's full width: beside the ring they were so narrow that words broke ("Review ed").
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

type Node = { id: string; component: string; children?: unknown };
test("no row of stat tiles sits in a column beside the ring", () => {
  const lists: Node[][] = [];
  JSON.parse(readFileSync("apps/learning-lab.utopia.json", "utf8"), (k, v: unknown) => { if (k === "components" && Array.isArray(v)) lists.push(v as Node[]); return v; });
  let checked = 0;
  for (const list of lists) {
    const by = new Map(list.map((c) => [c.id, c]));
    const kids = (c?: Node) => (Array.isArray(c?.children) ? (c.children as string[]).map((id) => by.get(id)) : []);
    for (const row of by.values()) {
      if (row.component !== "Row" || !kids(row).some((k) => k?.component === "Ring")) continue;
      checked++;
      for (const col of kids(row)) expect(kids(col).some((k) => kids(k).some((s) => s?.component === "Stat"))).toBe(false);
    }
  }
  expect(checked).toBeGreaterThan(0);
});

test("three tiles across a phone have captions short enough to stay on one line", () => {
  expect(readFileSync("apps/learning-lab.utopia.json", "utf8")).not.toMatch(/"caption":\s*"remembered"/);
});
