// Drag and drop between apps (ADR 0070, R4): a row of one app dragged onto a view of another lands there as a record. The drag carries the clipboard's app-typed item (clipboard.ts), so a drop
// and a paste are the same thing. Moving writes through the action engine's data.write (caller = the app dropped onto, so its own consent applies), then runs the source's declared `remove` action.
import type { DragEvent } from "react";
import { execute } from "../../packages/runtime/capabilities";
import { decode, encode, ITEM_MIME, type AppItem } from "./clipboard";

type Caller = Parameters<typeof execute>[2];
export type Moved = { ok: true; id: string } | { ok: false; text: string };

/** Web props that make an element draggable as `item`. */
export const dragProps = (item: AppItem) => ({ draggable: true, onDragStart: (e: DragEvent) => { for (const [t, v] of Object.entries(encode({ item }))) e.dataTransfer.setData(t, v); e.dataTransfer.effectAllowed = "copyMove"; } });
/** Web props that make an element take a dropped record; `on` gets it and the drop's own text/files are ignored. */
export const dropProps = (on: (item: AppItem, e: DragEvent) => void) => ({
  onDragOver: (e: DragEvent) => { if (Array.from(e.dataTransfer?.types ?? []).includes(ITEM_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } },
  onDrop: (e: DragEvent) => { const flavors = Object.fromEntries(Array.from(e.dataTransfer.types).map((t) => [t, e.dataTransfer.getData(t)])), { item } = decode(flavors); if (item) { e.preventDefault(); on(item, e); } },
});

/** Move `item` into `to.collection` of app `to.app` (new id, fields kept), then remove it from where it came from. Nothing is removed when the write was refused (no data loss). */
export async function moveRecord(item: AppItem, to: { app: string; collection: string }, caller: Caller): Promise<Moved> {
  const { id: _old, ...value } = item.row as { id?: string } & Record<string, unknown>;
  const w = await execute<{ id: string }>("data.write", { app: to.app, collection: to.collection, value }, caller);
  if (!w.ok) return { ok: false, text: w.text };
  if (item.remove) {
    const r = await execute(`${item.app}.${item.remove}`, { id: item.row.id }, caller);
    if (!r.ok) return { ok: false, text: `Copied, but ${item.app} would not remove the original: ${r.text}` };
  }
  return { ok: true, id: w.value.id };
}
