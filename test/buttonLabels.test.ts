// A button whose words can come out empty is invisible but still pressable: it needs a `visible` rule.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

type Obj = Record<string, unknown>;
const canBeEmpty = (t: unknown): boolean => {
  if (t === "") return true;
  const c = t as { "@call"?: string; args?: { then?: unknown; else?: unknown } } | undefined;
  return c?.["@call"] === "if" && (canBeEmpty(c.args?.then) || canBeEmpty(c.args?.else));
};

describe("every app", () => {
  it("has no button with words that can be empty and no visible rule", () => {
    const bad: string[] = [];
    for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
      const walk = (o: unknown): void => {
        if (!o || typeof o !== "object") return;
        const list = (o as Obj).components as Obj[] | undefined;
        if (Array.isArray(list)) {
          const by = new Map(list.map((c) => [c.id, c]));
          for (const c of list) {
            const words = by.get(c.child);
            if (c.component === "Button" && c.visible === undefined && words?.component === "Text" && canBeEmpty(words.text)) bad.push(`${f}: ${String(c.id)}`);
          }
        }
        Object.values(o).forEach(walk);
      };
      walk(JSON.parse(readFileSync(`apps/${f}`, "utf8")));
    }
    expect(bad).toEqual([]);
  });
});
