import type { JsonObject } from "@utopia/a2ui";
import { isObj } from "@utopia/util/obj";
import { RESUME } from "@utopia/util/left";
import { hasLocked, isLocked } from "@utopia/runtime/shut";
import { ls } from "@utopia/util/store";
// Pick up where you left off (docs/guide/resume.md): the screen an app was on, a note when you parked it, and what changed while you were away.
// Selected record, draft and form text already live in the app's saved data; this keeps the one thing that was not: where in the app you were.
export type Resume = { stack: string[]; at: number; note?: string; parked?: boolean };
const PARKED = "utopia:parked", VISIT = "utopia:lastVisit", HIDDEN = "utopia:awayHidden";
const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(ls().getItem(k) ?? "null") as T) ?? d; } catch { return d; } };

/** Where an app was left: its screens, innermost last. Only kept when it is deeper than its first screen (or parked), so a fresh open stays fresh. */
export function saveResume(id: string, stack: string[], note?: string, now = Date.now()) {
  const was = resumeOf(id), parked = !!note || (!!was?.parked && stack.length > 1), kept = note ?? (parked ? was?.note : undefined);
  if (stack.length < 2 && !note) return was?.parked && now - was.at < 5000 ? undefined : endResume(id); // leaving right after parking must not undo it
  ls().setItem(RESUME(id), JSON.stringify({ stack, at: now, ...(kept && { note: kept }), ...(parked && { parked: true }) } satisfies Resume));
  const list = parkedList().filter((p) => p !== id);
  ls().setItem(PARKED, JSON.stringify(parked ? [id, ...list] : list));
}
export const resumeOf = (id: string): Resume | null => read<Resume | null>(RESUME(id), null);
export function endResume(id: string) {
  ls().removeItem(RESUME(id));
  ls().setItem(PARKED, JSON.stringify(parkedList().filter((p) => p !== id)));
}
const parkedList = () => read<string[]>(PARKED, []);
/** Apps set aside with a note, newest first; Home shows it, so not what it says of an app with a lock. */
export const parked = (): { app: string; note: string; at: number }[] => parkedList().flatMap((app) => { const r = resumeOf(app); return r?.parked ? [{ app, note: (!isLocked(app) && r.note) || "", at: r.at }] : []; });
/** The saved screens that still exist in the app (it may have been updated since); empty when none do. */
export const restorable = (r: Resume | null, screens: string[]): string[] => (r && screens.includes(r.stack[0]) ? r.stack.filter((s) => screens.includes(s)) : []);

/** The app is shut by its own lock, or its open row is locked: its screen comes back only through the app's own Unlock. */
export const lockedOpen = (d: JsonObject, app: string): boolean => (d.view as JsonObject | undefined)?.locked === true || lockedRow(d, app);
export const lockedRow = (d: JsonObject, app: string): boolean => { const id = (d.ui as JsonObject | undefined)?.open; return !!id && Object.values(d).some((l) => Array.isArray(l) && hasLocked(app, { l: l.filter((r) => isObj(r) && r.id === id) })); };

/** Away for this long and Home says what happened meanwhile. */
export const AWAY = 4 * 36e5;
export const visited = (now = Date.now()) => ls().setItem(VISIT, String(now));
export type Away = { since: number; inbox: number; changed: string[]; parked: number };
/** What happened while you were away: inbox notes that need you, apps whose saved version changed (a sync, an update), apps parked. Null when you were not away, nothing happened, or you hid it. */
export function awayOf(o: { inbox: { at: number; info?: boolean }[]; changed: (since: number) => string[] }, now = Date.now()): Away | null {
  const since = Number(ls().getItem(VISIT) ?? 0);
  if (!since || now - since < AWAY || Number(ls().getItem(HIDDEN) ?? 0) === since) return null;
  const a: Away = { since, inbox: o.inbox.filter((n) => !n.info && n.at > since).length, changed: o.changed(since), parked: parked().length };
  return a.inbox || a.changed.length || a.parked ? a : null;
}
/** Collapse the card until the next time you are away. */
export const hideAway = (a: Away) => ls().setItem(HIDDEN, String(a.since));
