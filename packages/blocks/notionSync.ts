// Synced blocks (ADR 0073, N3), in Notion's own shape: an original is `{type: "synced_block", synced_block: {synced_from: null}, children}`, a copy points at it with
// `synced_from: {block_id}`. `live` (notionLive.ts) keeps every member of a group showing the same children, whichever one was edited. Pure.
import type { Block } from "./notion";
import { make } from "./editor";
import { newId } from "@utopia/util/id";
import { isSynced, mapBlocks, walk } from "./notionTree";

/** A block (and what is inside it) becomes the original of a new synced group: the same place, the same content. */
export function syncMake(children: Block[], id: string): Block[] {
  return mapBlocks(children, (b) => (b.id !== id || isSynced(b) ? b : ({ ...make("synced_block", "", { synced_from: null }), id: newId(), children: [b], has_children: true } as Block)));
}
const first = (b: Block) => (isSynced(b) ? b : undefined);
type Note = { id?: string; title?: string; children?: Block[]; locked?: boolean; trashed?: boolean };
const shown = (n?: Note) => !n?.locked && !n?.trashed;
/** A copy of a synced block (found in any of the notes) added at the end of the note `to`; its blocks are the original's, so editing either edits both. */
export function syncPaste(notes: readonly unknown[], to: string, source: string): Block[] | undefined {
  let src: ReturnType<typeof first>;
  for (const n of (notes as Note[]).filter((x) => x?.id === to || shown(x))) for (const b of walk(n?.children)) if (!src && isSynced(b) && b.id === source) src = b;
  if (!src) return undefined;
  const key = src.synced_block.synced_from?.block_id ?? src.id, target = notes.find((n) => (n as { id?: string })?.id === to) as { children?: Block[] } | undefined;
  const copy = { ...make("synced_block", "", { synced_from: { block_id: key } }), children: structuredClone(src.children ?? []), has_children: true } as Block;
  return [...(target?.children ?? []), copy];
}
/** The synced originals of every note that is not locked or in the Trash, for a "paste synced copy of…" menu. */
export function syncSources(notes: readonly unknown[]): { id: string; note: string; title: string }[] {
  const out: { id: string; note: string; title: string }[] = [];
  for (const n of notes as Note[]) for (const b of walk(n?.children)) if (isSynced(b) && !b.synced_block.synced_from && shown(n)) out.push({ id: b.id, note: String(n.id ?? ""), title: String(n.title || "Untitled") });
  return out;
}
