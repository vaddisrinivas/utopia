// `weight` shares a Row's width. On a Column's button it is flex: 1, which on phones draws a tall empty card (Sleep Log "+ Log").
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { keptFiles } from "../scripts/lib/catalog";

type C = { id: string; component: string; weight?: number; children?: unknown };
const lists = (v: unknown): C[][] => (!v || typeof v !== "object" ? [] : Object.entries(v).flatMap(([k, x]) => (k === "components" && Array.isArray(x) ? [x as C[]] : lists(x))));

it("no app gives a Column's button a weight", () => {
  const bad = [...keptFiles(), ...readdirSync("apps/system").filter((f) => f.endsWith(".utopia.json")).map((f) => `system/${f}`)].flatMap((f) =>
    lists(JSON.parse(readFileSync(`apps/${f}`, "utf8"))).flatMap((all) => {
      const inColumn = new Set(all.filter((c) => c.component === "Column" && Array.isArray(c.children)).flatMap((c) => c.children as string[]));
      return all.filter((c) => c.component === "Button" && c.weight !== undefined && inColumn.has(c.id)).map((c) => `${f}: ${c.id}`);
    }));
  expect(bad).toEqual([]);
});
