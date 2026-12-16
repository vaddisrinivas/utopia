// Notes keep their databases and synced blocks live (ADR 0073, N3). The runtime hands `live` the app's data after every step: the notes whose rows changed since last time
// (compared by identity, so it costs nothing when nothing changed) get their formulas and rollups worked out again and their synced blocks mirrored. Pure.
import type { Block } from "./notion";
import { isDb, isSynced, kids, mapBlocks, noteBlocks, walk, type Rec } from "./notionTree";
import { isLive, refreshDb, type Db, type Lookup } from "./notionCalc";
import { runDaily } from "./notionAct";

type Note = Rec & { id?: string; children?: Block[] };

/** The databases of a set of notes by every name a relation may use: the Notion database id, the block id, the title. A note's own come first. */
export function indexDbs(notes: readonly unknown[], own?: number): Lookup {
  const maps = new Map<string, Db>();
  const add = (n: unknown, first: boolean) => { for (const b of walk(noteBlocks(n))) if (isDb(b)) { const db = b.child_database.database; for (const k of [db.schema.id, b.id, String(b.child_database.title ?? "").toLowerCase()]) if (k && (first || !maps.has(k))) maps.set(k, db); } };
  notes.forEach((n, i) => i !== own && add(n, false));
  if (own !== undefined) add(notes[own], true);
  return (id) => maps.get(id) ?? maps.get(id.toLowerCase());
}

const refreshNote = (notes: readonly unknown[], i: number, now: number): Note => {
  const note = notes[i] as Note, blocks = noteBlocks(note);
  if (!blocks) return note;
  let look: Lookup | undefined;
  const lookup: Lookup = (id) => (look ??= indexDbs(notes, i))(id);
  let cur = blocks;
  for (let pass = 0; pass < 2; pass++) {
    const next = mapBlocks(cur, (b) => { if (!isDb(b) || !isLive(b.child_database.database.schema)) return b; const db = refreshDb(b.child_database.database, lookup, now); return db === b.child_database.database ? b : ({ ...b, child_database: { ...b.child_database, database: db } } as Block); });
    if (next === cur) break;
    cur = next; look = undefined;
    notes = notes.map((n, k) => (k === i ? { ...note, children: cur } : n));
  }
  return cur === blocks ? note : { ...note, children: cur };
};
const liveBlocks = (blocks: Block[] | undefined) => { for (const b of walk(blocks)) if (isDb(b) || isSynced(b)) return true; return false; };
const hasRollup = (blocks: Block[] | undefined) => { for (const b of walk(blocks)) if (isDb(b) && Object.values(b.child_database.database.schema.properties).some((s) => s.type === "rollup")) return true; return false; };
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Synced blocks: the group of a block is its source's id. The copy someone just edited is the truth; every other member takes its content. */
function mirror(notes: Note[], changed: number[]): Note[] {
  let out = notes;
  for (const i of changed) {
    for (const b of walk(noteBlocks(out[i]))) {
      if (!isSynced(b)) continue;
      const key = b.synced_block.synced_from?.block_id ?? b.id, content = kids(b);
      out = out.map((n, j) => {
        const bl = noteBlocks(n);
        if (!bl) return n;
        const next = mapBlocks(bl, (x) => (isSynced(x) && x !== b && (x.synced_block.synced_from?.block_id ?? x.id) === key && !same(kids(x), content) ? ({ ...x, children: content, has_children: content.length > 0 } as Block) : x));
        return next === bl ? n : { ...n, children: next };
      });
    }
  }
  return out;
}

/** The data with its notes' databases and synced blocks brought up to date. `seen` is the `pages` array `live` returned last time (none: all of them). */
export function live(data: Rec, seen: unknown, now = Date.now()): { data: Rec; pages: unknown } {
  const pages = data.pages;
  if (!Array.isArray(pages) || pages === seen) return { data, pages };
  if (seen === undefined) { const days = runDaily(pages, now) as unknown[]; if (days !== pages) return live({ ...data, pages: days }, null, now); } // opening: today's automations catch up
  const before = new Set(Array.isArray(seen) ? seen : []), changed = pages.flatMap((n, i) => (before.has(n) || !liveBlocks(noteBlocks(n)) ? [] : [i]));
  if (!changed.length) return { data, pages };
  let notes = pages as Note[];
  for (const i of changed) { const n = refreshNote(notes, i, now); if (n !== notes[i]) notes = notes.map((x, k) => (k === i ? n : x)); }
  notes = mirror(notes, changed);
  const rest = notes.flatMap((n, i) => (changed.includes(i) || !hasRollup(noteBlocks(n)) ? [] : [i])); // notes elsewhere that roll up what changed
  for (const i of rest) { const n = refreshNote(notes, i, now); if (n !== notes[i]) notes = notes.map((x, k) => (k === i ? n : x)); }
  return notes === pages ? { data, pages } : { data: { ...data, pages: notes }, pages: notes };
}
