import type { Block } from "@utopia/blocks/notion";
import { toBN, type BN, type Origin } from "./notionBlocks";

/** What `begin` needs of the BlockNote editor. */
type Doc = { document: unknown[]; insertBlocks(blocks: never, at: never, where: "before"): unknown };
const typedIn = (d: BN[]) => d.some((b) => b.type !== "paragraph" || (b.content as unknown[] | undefined)?.length);
/**
 * The note arrives. On a busy phone that is seconds after the page shows and takes typing: what was typed meanwhile stays, caret and all, under what the note already holds.
 * False when nothing was typed: the page then just shows the note.
 */
export function begin(editor: Doc, blocks: Block[], origin: Origin): boolean {
  if (!typedIn(editor.document as BN[])) return false;
  if (blocks.length) editor.insertBlocks(toBN(blocks, origin) as never, editor.document[0] as never, "before");
  return true;
}
