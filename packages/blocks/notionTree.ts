// Walking a note's block tree (ADR 0073, N3): the databases and synced blocks inside it, and a copy-on-write map over it. Pure.
import type { Block } from "./notion";
import type { Db } from "./notionCalc";

export type Rec = Record<string, unknown>;
export const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
type Note = Rec & { id?: string; children?: Block[] };
export type DbBlock = Block & { child_database: Rec & { title?: string; views?: Rec[]; database: Db; buttons?: Rec[]; automations?: Rec[] } };
export const isDb = (b: unknown): b is DbBlock => isObj(b) && b.type === "child_database" && isObj(b.child_database) && isObj((b.child_database as Rec).database);
export const isSynced = (b: unknown): b is Block & { synced_block: { synced_from: { block_id: string } | null } } => isObj(b) && b.type === "synced_block" && isObj(b.synced_block);
export const kids = (b: Block): Block[] => b.children ?? [];

/** Every block of a tree, depth first. */
export function* walk(blocks: readonly Block[] | undefined): Generator<Block> {
  for (const b of blocks ?? []) { yield b; yield* walk(kids(b)); }
}
/** The tree with `f` applied to every block (children first); the same array back when `f` changed nothing. */
export function mapBlocks(blocks: Block[], f: (b: Block) => Block): Block[] {
  let moved = false;
  const out = blocks.map((b) => {
    const k = kids(b), nk = k.length ? mapBlocks(k, f) : k, x = nk === k ? b : ({ ...b, children: nk } as Block), y = f(x);
    if (y !== b) moved = true;
    return y;
  });
  return moved ? out : blocks;
}
export const noteBlocks = (n: unknown): Block[] | undefined => (isObj(n) && Array.isArray(n.children) ? (n.children as Block[]) : undefined);

