// @no-shell
// N2 (ADR 0073 §8): every note Notes ships with, and every template, becomes Notion blocks and reads back as the same text.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blocksToMd, bodyOf, mdToBlocks, noteBlocks } from "@utopia/blocks/noteMd";
import * as E from "@utopia/blocks/editor";

const app = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));
const data = app.messages[0].createSurface.dataModel as { pages: { id: string; title: string; body: string }[]; templates: { name: string; body: string }[] };
const titles = new Map(data.pages.map((x) => [x.title.toLowerCase(), x.id]));
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());

describe("markdown <-> blocks", () => {
  for (const p of [...data.pages.map((x) => ({ name: x.title, body: x.body })), ...data.templates.map((x) => ({ name: `template ${x.name}`, body: x.body }))]) {
    it(`round-trips ${p.name}`, () => {
      const blocks = mdToBlocks(p.body), back = blocksToMd(blocks);
      expect(lines(back)).toEqual(lines(p.body));
      const linked = blocksToMd(mdToBlocks(p.body, titles)); // with the notes known, [[links]] become mentions and read back the same
      expect(lines(linked)).toEqual(lines(p.body));
      expect(blocksToMd(mdToBlocks(back))).toBe(back); // and is stable from then on
    });
  }
  it("makes the blocks a person expects", () => {
    const b = mdToBlocks("## Goals\n- Ship the **beta**\n  - nested\n1. one\n- [x] done\n> said\n```js\nlet a\n```\n| A | B |\n|---|---|\n| 1 | 2 |");
    expect(b.map((x) => x.type)).toEqual(["heading_2", "bulleted_list_item", "numbered_list_item", "to_do", "quote", "code", "table"]);
    expect(b[1].children?.[0].type).toBe("bulleted_list_item");
    expect(E.richOf(b[1]).map((r) => r.annotations?.bold)).toEqual([false, true]);
    expect(b[6].children).toHaveLength(2);
  });
  it("a [[link]] to a known note becomes a mention of it; an unknown one stays text", () => {
    const [p] = mdToBlocks("See [[Launch plan]] and [[Nowhere]]", titles);
    expect(E.richOf(p).flatMap((r) => (r.type === "mention" ? [r.mention] : []))).toEqual([{ type: "page", page: { id: "p1" } }]);
    expect(E.textOf(p)).toBe("See Launch plan and [[Nowhere]]");
  });
  it("an old note keeps its photo and checklist rows as blocks", () => {
    const b = noteBlocks({ body: "hi", photo: "data:image/png;base64,AA" }, [{ text: "milk", done: true }]);
    expect(b.map((x) => x.type)).toEqual(["image", "paragraph", "to_do"]);
  });
  it("the database templates are databases with views, ready to start a page from", () => {
    const dbs = (data.templates as unknown as { name: string; blocks?: string }[]).filter((t) => t.blocks);
    expect(dbs.length).toBeGreaterThanOrEqual(11);
    for (const t of dbs) {
      const [b] = noteBlocks({ body: "", blocks: t.blocks });
      const c = (b as unknown as { child_database: { views: unknown[]; database: { schema: { properties: Record<string, { type: string }> }; rows: unknown[] } } }).child_database;
      expect(b.type, t.name).toBe("child_database");
      expect(c.views.length, t.name).toBeGreaterThanOrEqual(2);
      expect(Object.values(c.database.schema.properties).some((p) => p.type === "title"), t.name).toBe(true);
      expect(c.database.rows.length, t.name).toBeGreaterThan(0);
    }
  });
  it("an empty text is no blocks; a row with children reads from them", () => {
    expect(mdToBlocks("")).toEqual([]);
    expect(bodyOf({ body: "x", children: mdToBlocks("hello") })).toBe("hello");
    expect(bodyOf({ body: "old" })).toBe("old");
  });
});
describe("Markdown people and other apps write", () => {
  const back = (t: string) => blocksToMd(mdToBlocks(t)), runs = (t: string) => (mdToBlocks(t)[0] as any).paragraph.rich_text.map((r: any) => r.href ?? r.plain_text);
  it("a bar inside a table cell stays in the cell", () => expect(back("| a | b |\n|---|---|\n| x \\| y | z |")).toBe("| a | b |\n|---|---|\n| x \\| y | z |"));
  it("a code block whose first line says more than the language ends where it ends", () => expect(mdToBlocks("```js title=\"x\"\na\n```\nafter").map((b) => b.type)).toEqual(["code", "paragraph"]));
  it("stars with spaces around are not slanted words, a bracket in an address is part of it", () => {
    expect(runs("2 * 3 * 4 and *so*")).toEqual(["2 * 3 * 4 and ", "so"]);
    expect(runs("[x](https://en.wikipedia.org/wiki/Foo_(bar)) y")).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)", " y"]);
    expect(runs("([x](https://a.b/c))")).toEqual(["(", "https://a.b/c", ")"]);
  });
});
