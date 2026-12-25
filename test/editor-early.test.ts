// @vitest-environment jsdom
// @no-shell
// The editor page shows, and takes typing, before the app has sent it the note (seconds later on a busy phone, right after an install). Showing the note then must not wipe what was typed.
import { BlockNoteEditor } from "@blocknote/core";
import { expect, it } from "vitest";
import type { Block } from "@utopia/blocks/notion";
import { begin } from "@utopia/editor/begin";
import { fromBN, type BN } from "@utopia/editor/notionBlocks";

const block = (id: string, s: string) => ({ object: "block", id, type: "paragraph", has_children: false, paragraph: { rich_text: [{ type: "text", text: { content: s }, plain_text: s }] } }) as unknown as Block;
const page = (typed: string) => { const e = BlockNoteEditor.create(); if (typed) e.updateBlock(e.document[0], { content: typed }); return e; };
const lines = (e: ReturnType<typeof page>) => (fromBN(e.document as unknown as BN[]) as unknown as { type: string; paragraph?: { rich_text: { plain_text: string }[] } }[]).map((b) => (b.paragraph?.rich_text ?? []).map((r) => r.plain_text).join(""));

it("letters typed into a new note before it arrives stay, in the block the caret is in", () => {
  const e = page("abc"), at = e.document[0].id;
  expect(begin(e, [], new Map())).toBe(true);
  expect(lines(e)).toContain("abc");
  expect(e.document[0].id).toBe(at);
});
it("typed into a note that holds text: the note comes first, the typed letters after it", () => {
  const e = page("abc"), at = e.document[0].id;
  expect(begin(e, [block("a", "old one"), block("b", "old two")], new Map())).toBe(true);
  expect(lines(e).filter(Boolean)).toEqual(["old one", "old two", "abc"]);
  expect(e.document.some((b) => b.id === at)).toBe(true);
});
it("nothing typed: the page just shows the note", () => expect(begin(page(""), [block("a", "old one")], new Map())).toBe(false));
