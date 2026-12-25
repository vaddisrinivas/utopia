// Walking a note's block tree (ADR 0073, N3): the databases and synced blocks inside it, and a copy-on-write map over it. Pure.
import type { Block } from "./notion";
import type { Db } from "./notionCalc";
import { isObj } from "@utopia/util/obj";
export { isObj } from "@utopia/util/obj";

export type Rec = Record<string, unknown>;
type Note = Rec & { id?: string; children?: Block[] };
export type DbBlock = Block & { child_database: Rec & { title?: string; views?: Rec[]; database: Db; buttons?: Rec[]; automations?: Rec[] } };
export const isDb = (b: unknown): b is DbBlock => isObj(b) && b.type === "child_database" && isObj(b.child_database) && isObj((b.child_database as Rec).database);
export const isSynced = (b: unknown): b is Block & { synced_block: { synced_from: { block_id: string } | null } } => isObj(b) && b.type === "synced_block" && isObj(b.synced_block);
export const kids = (b: Block): Block[] => b.children ?? [];

const stray = (b: Block | null | undefined) => !b?.type || (b.type !== "child_database" && isObj((b as Rec).child_database));
/** A note whose blocks hold a gap, or a database's data in a block that is none (rows once written to the wrong place): the gap goes, the data becomes a database of its own after that block, made from `empty`. The same array when all is well. */
export function mended(blocks: Block[], note: string, empty: () => Block): Block[] {
  if (!blocks.some(stray)) return blocks;
  return blocks.flatMap((b, i) => {
    if (!stray(b)) return [b];
    const { child_database: c, ...rest } = (b ?? {}) as Rec, made = empty() as DbBlock, own = rest.type ? [rest as unknown as Block] : [];
    return !isObj(c) || !isObj(c.database) ? own : [...own, { ...made, id: `${rest.id ?? `${note}-${i}`}-db`, child_database: { ...made.child_database, ...(Array.isArray(c.views) && c.views.length ? { views: c.views } : {}), database: c.database } } as Block]; // the same id on every device
  });
}
/** Where a database inside other blocks stands, as a data path under the note's `children`. */
export function dbPath(blocks: readonly Block[], id: string): string | undefined {
  for (const [i, b] of blocks.entries()) { if (isDb(b) && b.id === id) return `${i}`; const in_ = dbPath(kids(b), id); if (in_) return `${i}/children/${in_}`; }
  return undefined;
}
/** Every block of a tree, depth first. */
export function* walk(blocks: readonly Block[] | undefined): Generator<Block> {
  for (const b of blocks ?? []) if (b) { yield b; yield* walk(kids(b)); }
}
/** The tree with `f` applied to every block (children first); the same array back when `f` changed nothing. */
export function mapBlocks(blocks: Block[], f: (b: Block) => Block): Block[] {
  let moved = false;
  const out = blocks.map((b) => {
    if (!b) return b;
    const k = kids(b), nk = k.length ? mapBlocks(k, f) : k, x = nk === k ? b : ({ ...b, children: nk } as Block), y = f(x);
    if (y !== b) moved = true;
    return y;
  });
  return moved ? out : blocks;
}
export const noteBlocks = (n: unknown): Block[] | undefined => (isObj(n) && Array.isArray(n.children) ? (n.children as Block[]) : undefined);

