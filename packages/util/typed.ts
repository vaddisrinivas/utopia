// What was typed into a page and is not in the app's data yet. Saving an app's data takes a moment (seconds on a busy phone), so a page saves when the typing rests; until then each letter
// lands here at once, only the blocks it changed. If the app is stopped in between, the page puts it in place when it opens next. One page at a time, on this device only, gone once saved.
import { newUuid } from "./id";
import { canon } from "./json";
import { onRemoved } from "./removed";
import { ls, readJson, writeJson } from "./store";

type Block = { id: string };
/** `was` became `now`, after the block `after` ("" = at the start). */
export type Typed = { after: string; was: Block[]; now: Block[] };
const KEY = "utopia:draft", str = canon; // not the order of the keys: a block comes back from a sync with them in another one
let app: string | null = null;
/** Someone is in the block editor: its page has the focus, which the app cannot see from outside. */
export const caret = { on: false };
/** Saves of what still waits in an open editor: run before the screen changes, as the app takes writes only from the screen on top. A promise: letters are still on their way from the editor's page. */
export const unsaved = new Set<() => unknown>();
export const saveUnsaved = (): Promise<unknown> | undefined => { const late = [...unsaved].map((save) => save()).filter((x) => x instanceof Promise); return late.length ? Promise.all(late) : undefined; };

/** The app on screen; null for a locked one: its text is never written outside its sealed data. */
export const typedIn = (id: string | null) => void (app = id);
export const dropTyped = () => { try { const was = ls().getItem(KEY), drop = () => void (ls().getItem(KEY) === was && ls().removeItem(KEY)), q = globalThis.navigator?.locks; void (q ? q.request("utopia:storage", drop) : drop()); } catch { /* no store: nothing was kept */ } }; // after the save has landed: on web the store writes behind the call, holding this lock, and a reload stops it
export const keepTyped = (doc: string, was: Block[], now: Block[]) => !!app && writeJson(KEY, { app, doc, typed: typedFrom(was, now) });
/** The blocks that `now` changed in `was`. */
export function typedFrom<B extends Block>(was: B[], now: B[]): Typed {
  let a = 0, z = 0;
  while (a < was.length && a < now.length && str(was[a]) === str(now[a])) a++;
  while (z < was.length - a && z < now.length - a && str(was[was.length - 1 - z]) === str(now[now.length - 1 - z])) z++;
  return { after: now[a - 1]?.id ?? "", was: was.slice(a, was.length - z), now: now.slice(a, now.length - z) };
}
/** Block by block: each side's change stays. */
function merged<B extends Block>(blocks: B[], t: Typed, have: Set<string>): B[] | null {
  const now = t.now as B[], of = (l: Block[], id: string) => l.find((b) => b.id === id), same = (x?: Block, y?: Block) => !!x && !!y && str(x) === str(y);
  const out = blocks.filter((b) => of(now, b.id) || !same(b, of(t.was, b.id))); // taken away here and left alone there
  let i = t.after ? (out.findIndex((b) => b.id === t.after) + 1 || out.length) - 1 : -1; // the neighbour above
  for (const b of now) {
    const at = out.findIndex((x) => x.id === b.id), was = of(t.was, b.id);
    if (at >= 0) i = at;
    if (same(b, was) || have.has(str(b))) continue; // not typed in, or there already
    if (at >= 0 && same(out[at], was)) out[at] = b;
    else out.splice(++i, 0, at < 0 ? b : { ...b, id: newUuid() });
  }
  return str(out) === str(blocks) ? null : out;
}
/** `blocks` with what was typed in place, or null when there is nothing to do. A block changed meanwhile by another device too: both are kept, the typed text under the other. */
export function withTyped<B extends Block>(blocks: B[], t: Typed): B[] | null {
  const now = t.now as B[], have = new Set(blocks.map(str));
  if (now.every((b) => have.has(str(b))) && t.was.every((b) => now.some((n) => n.id === b.id) || !have.has(str(b)))) return null;
  const at = t.was.length ? blocks.findIndex((b) => b.id === t.was[0]!.id) : t.after ? blocks.findIndex((b) => b.id === t.after) + 1 : 0;
  if (at >= 0 && (at > 0 || !t.after || t.was.length) && t.was.every((b, i) => str(blocks[at + i]) === str(b)) && (t.was.length || now.every((b) => !blocks.some((x) => x.id === b.id)))) return [...blocks.slice(0, at), ...now, ...blocks.slice(at + t.was.length)];
  return merged(blocks, t, have);
}
/** What is left to put into the page `doc`. */
export const typedFor = (doc: string): Typed | null => { const k = readJson<{ app: string; doc: string; typed: Typed } | null>(KEY, null); return k && k.app === app && k.doc === doc ? k.typed : null; };
onRemoved((id) => { if (readJson<{ app?: string } | null>(KEY, null)?.app === id) dropTyped(); });
