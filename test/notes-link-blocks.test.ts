// FIX3-notes: an unknown editor block (a pasted file/video URL) never comes back as an "opaque" Notion block; a URL becomes a bookmark.
import { describe, expect, it } from "vitest";
import { fromBN, toBN } from "@utopia/editor/notionBlocks";
import type { Block } from "@utopia/blocks/notion";

describe("unknown editor blocks", () => {
  it("a file block with a URL is stored as a bookmark", () => {
    const [b] = fromBN([{ id: "f1", type: "file", props: { url: "https://www.youtube.com/watch?v=8ZT4pw_sZuM" }, children: [] }] as never);
    expect(b.type).toBe("bookmark");
    expect((b as unknown as { bookmark: { url: string } }).bookmark.url).toContain("watch?v=8ZT4pw_sZuM");
  });
  it("an unknown block without a URL becomes a paragraph, never opaque", () => {
    const [b] = fromBN([{ id: "x1", type: "mystery", children: [] }] as never);
    expect(b.type).toBe("paragraph");
  });
  it("a bookmark loads into the editor as an opaque atom carrying the url", () => {
    const bm = { object: "block", id: "b", type: "bookmark", bookmark: { url: "https://youtu.be/8ZT4pw_sZuM", caption: [] }, has_children: false, archived: false } as unknown as Block;
    const [n] = toBN([bm]);
    expect(n.type).toBe("opaque");
    expect(fromBN([n])[0].type).toBe("bookmark");
  });
});

describe("old notes holding a literal opaque block", () => {
  it("loads and saves back without throwing", () => {
    const old = { object: "block", id: "o", type: "opaque", has_children: false, archived: false } as unknown as Block;
    const [n] = toBN([old]);
    expect(n.type).toBe("opaque");
    expect(() => fromBN([n])).not.toThrow();
    expect(fromBN([n])[0].id).toBe("o");
  });
});
