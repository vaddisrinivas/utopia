// A heading in a row keeps its line: a List there is a scroller that takes half the row ("Edit task" broke in two on a phone). Use a Row for its buttons.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { keptFiles } from "../scripts/lib/catalog";

type C = { id: string; component: string; children?: unknown; text?: unknown };
const heading = (c: C) => c.component === "Text" && /(^|"then":|"else":)"#{1,3} /.test(JSON.stringify(c.text ?? ""));

it("no app has a List beside a heading in one row", () => {
  const bad = keptFiles().flatMap((f) =>
    (JSON.parse(readFileSync(`apps/${f}`, "utf8")) as { messages: { createSurface?: { components: C[] } }[] }).messages.flatMap((m) => {
      const all = m.createSurface?.components ?? [], by = new Map(all.map((c) => [c.id, c]));
      return all.filter((r) => r.component === "Row" && Array.isArray(r.children) && r.children.some((i) => heading(by.get(i as string) ?? ({} as C))) && r.children.some((i) => by.get(i as string)?.component === "List")).map((r) => `${f}:${r.id}`);
    }));
  expect(bad).toEqual([]);
});
