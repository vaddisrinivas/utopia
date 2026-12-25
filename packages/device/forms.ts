import { keepScreens } from "@utopia/runtime/session/crdt";
import { formsOf, partsOf } from "@utopia/runtime/session/forms";
import { initialData } from "@utopia/runtime/package";
import type { Conflict } from "@utopia/runtime/session/crdt";
import { isSealed } from "@utopia/sync/applock";
import type { JsonObject } from "@utopia/a2ui";
import { isObj } from "@utopia/util/obj";
import { library } from "@utopia/util/libraryPort";
import { readJson, writeJson } from "@utopia/util/store";

// What is half typed on this device: in which apps a form (runtime/session/forms.ts) was filled in here and neither saved nor cancelled.
// Another device's half-typed text never replaces it (device.ts `keepOpen`). An app without any takes the newest, so a form can be gone on with elsewhere.

const forms = (id: string): string[] => formsOf(library.get(id));
const at = (d: JsonObject | undefined, p: string): unknown => p.slice(1).split("/").reduce<unknown>((v, k) => (isObj(v) ? v[k] : undefined), d);

const empty = (v: unknown): boolean => v == null || v === "" || v === false || (Array.isArray(v) ? v.every(empty) : isObj(v) && Object.values(v).every(empty));
/** Whether `v` holds something beyond what the app starts with. */
export const filled = (v: unknown, start: unknown): boolean => !empty(v) && JSON.stringify(v) !== JSON.stringify(start) && (!isObj(v) || Object.entries(v).some(([k, x]) => filled(x, isObj(start) ? start[k] : undefined)));
const open = (id: string, d: JsonObject | undefined) => { const pkg = library.get(id), start = pkg ? initialData(pkg) : {}; return forms(id).some((p) => filled(at(d, p), at(start, p))); };

const untouched = (v: unknown, start: unknown) => v === undefined || JSON.stringify(v) === JSON.stringify(start) || (empty(v) && empty(start)); // a default somebody cleared is their edit
/** Whether what a question would lose is a form nobody filled in: that is nothing two people changed. */
export function nobodyTyped(c: Pick<Conflict, "app" | "path" | "other">): boolean {
  const p = c.path.slice(c.app.length), pkg = library.get(c.app);
  return !!pkg && !isSealed(c.other) && forms(c.app).some((f) => p === f || p.startsWith(`${f}/`)) && untouched(c.other, at(initialData(pkg), p));
}

const TYPED = "utopia:typed";
/** The apps with something half typed here. The first time (after the update from a Utopia that didn't note it) what is filled in now counts as typed here. */
const typed = (): string[] => {
  const had = readJson<string[] | null>(TYPED, null);
  if (Array.isArray(had)) return had; // 2.8.8 also kept the editor's draft under this key
  const now = library.ids().filter((id) => open(id, library.data(id)));
  writeJson(TYPED, now);
  return now;
};
/** After a save on this device: notes a form filled in, and forgets one saved, cancelled or emptied. A save that leaves the forms as they were says nothing. */
export function noteTyped(id: string, before: JsonObject | undefined, after: JsonObject) {
  const had = typed(), all = (d: JsonObject | undefined) => JSON.stringify(forms(id).map((p) => at(d, p) ?? null)), is = open(id, after);
  if (all(before) !== all(after) && is !== had.includes(id)) writeJson(TYPED, is ? [...had, id] : had.filter((x) => x !== id));
}
/** `theirs`, with the forms, view and ui of the app `on` screen and of every app with something half typed here. Their saved entries all arrive. */
export function keepForms<T>(theirs: Record<string, T>, mine: Record<string, unknown> | undefined, on: string | undefined): Record<string, T> {
  const ids = [...new Set([...(on ? [on] : []), ...typed()])];
  return ids.length ? keepScreens(theirs, Object.fromEntries(ids.map((id) => [id, mine?.[id]])), (id) => partsOf(library.get(id))) : theirs;
}
