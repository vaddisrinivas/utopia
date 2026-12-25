// @utopia/editor contract: the page-to-app message schema, the protocol version, and the Notion <-> BlockNote converters.
import { describe, expect, it } from "vitest";
import { EditorToApp } from "@utopia/editor/contract";
import { V } from "@utopia/editor/protocol";
import { CONVERTER_VERSION, fromBN, inlineFromBN, inlineToBN, linkWords, toBN, type Origin } from "@utopia/editor/notionBlocks";
import { make, run } from "@utopia/blocks/editor";

const plain = (x: unknown) => JSON.parse(JSON.stringify(x));

describe("editor exports", () => {
  it("has the expected kinds", () => {
    for (const f of [toBN, fromBN, inlineToBN, inlineFromBN]) expect(typeof f).toBe("function");
    expect(typeof EditorToApp.safeParse).toBe("function");
    expect(V).toBe(1);
    expect(CONVERTER_VERSION).toBe(1);
  });
});

describe("EditorToApp", () => {
  it("accepts each page message and rejects a wrong version, an unknown type or a bad payload", () => {
    for (const m of [{ t: "ready" }, { t: "change", blocks: [{ id: "a", type: "paragraph" }] }, { t: "open", id: "p" }, { t: "edge", dir: "next" }, { t: "height", px: 10 }]) expect(EditorToApp.safeParse({ v: 1, ...m }).success).toBe(true);
    expect(EditorToApp.safeParse({ v: 2, t: "ready" }).success).toBe(false);
    expect(EditorToApp.safeParse({ v: 1, t: "boom" }).success).toBe(false);
    expect(EditorToApp.safeParse({ v: 1, t: "height", px: -1 }).success).toBe(false);
    expect(EditorToApp.safeParse({ v: 1, t: "edge", dir: "up" }).success).toBe(false);
  });
});

describe("notionBlocks", () => {
  it("round-trips text blocks through BlockNote unchanged", () => {
    const blocks = [make("heading_1", "Title"), make("paragraph", [run("a ", { bold: true }), run("b", { italic: true })]), make("to_do", "x", { checked: true })], from: Origin = new Map();
    const bn = plain(toBN(blocks, from));
    expect(bn.map((b: { type: string }) => b.type)).toEqual(["heading", "paragraph", "checkListItem"]);
    expect(plain(fromBN(bn, from))).toEqual(plain(blocks));
  });
  it("inline text maps both ways, and an empty run vanishes", () => {
    const bn = inlineToBN([run("hi", { bold: true })] as never);
    expect(bn).toEqual([{ type: "text", text: "hi", styles: { bold: true } }]);
    expect(inlineFromBN(bn)).toMatchObject([{ type: "text", plain_text: "hi", annotations: { bold: true } }]);
    expect(inlineToBN([run("")] as never)).toEqual([]);
    expect(inlineFromBN("")).toEqual([]);
  });
});

describe("KIT-11: a line indented under a paragraph or heading stays editable", () => {
  it.each(["paragraph", "heading"])("%s with a child", (type) => {
    const line = (id: string, t: string, children: unknown[] = []) => ({ id, type: t, ...(t === "heading" ? { props: { level: 2 } } : {}), content: [{ type: "text", text: id, styles: {} }], children });
    const [b] = toBN(fromBN([line("a", type, [line("b", "paragraph")])] as never));
    expect(b).toMatchObject({ type, children: [{ type: "paragraph" }] });
  });
});

describe("KIT-3: a link card's words", () => {
  it("keeps a bare % as written instead of throwing", () => {
    expect(linkWords(new URL("https://example.com/100%"))).toContain("100%");
    expect(linkWords(new URL("https://example.com/a%20b"))).toBe("a b");
  });
});
