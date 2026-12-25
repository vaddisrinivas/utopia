import type { UtopiaPackage } from "./package";
import { library } from "@utopia/util/libraryPort";
import { ls } from "@utopia/util/store";
import { mayOpen } from "@utopia/net/rules";
/** Whether an app is locked and shut right now (sync/applock.ts sets the real checks). Here so home.ts, search and the AI can ask without loading device auth. */
let check: (id: string) => boolean = () => false, lockedCheck: (id: string) => boolean = () => false;
/** Shut by a lock, or closed by whoever manages this device (ADR 0172). */
export const isShut = (id: string) => check(id) || (ownLock(id) && !opened.has(id)) || !mayOpen(id);
/** Locked at all, open or not. */
export const isLocked = (id: string) => lockedCheck(id) || ownLock(id);
export const setShutCheck = (f: (id: string) => boolean, locked: (id: string) => boolean) => void ((check = f), (lockedCheck = locked));

// An app's own lock: a switch in its settings and `/view/locked` in its formulas. It hides, it does not seal: the stored data stays readable to who reads the files.
const opened = new Set<string>(); // in memory only: every start of Utopia asks again
export const hasOwnLock = (p: UtopiaPackage) => "/view/locked" in (p.utopia.computed ?? {});
/** The app's own lock is on. The stored text is looked at first, so asking costs nothing for the many apps without one. */
const ownLock = (id: string) => {
  if (!ls()?.getItem(`utopia:data:${id}`)?.includes('"lock":true')) return false;
  const p = library.get(id);
  return !!p && hasOwnLock(p) && (library.data(id)?.settings as { lock?: unknown } | undefined)?.lock === true;
};
export const ownOpen = (id: string) => opened.has(id);
export const setOwnOpen = (id: string, on: boolean) => flip(opened, id, on);
/** Apps left with a locked entry on screen: covered until the person's check. */
const covered = new Set<string>(), heard = new Set<() => void>();
const flip = (set: Set<string>, id: string, on: boolean) => { if (set.has(id) !== on) { if (on) set.add(id); else set.delete(id); heard.forEach((f) => f()); } };
export const coverRow = (id: string, on: boolean) => flip(covered, id, on);
/** A check is due before this app's screen may show: its own lock is shut, or a locked entry was left on it. (An app sealed by Utopia's lock has no screen until it opens.) */
export const needsCheck = (id: string) => covered.has(id) || (ownLock(id) && !opened.has(id));
export const onOwn = (f: () => void) => (heard.add(f), () => void heard.delete(f));
/** Data without the rows a person locked one by one (a note, a journal entry), for anything outside the app's own screens. Never to be saved. */
export const unlocked = <T extends object | null | undefined>(d: T): T => (d && (Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? openRows(v) : v])) as T));
export const openRows = <R,>(rows: R[]) => rows.filter((r) => (r as { locked?: unknown } | null)?.locked !== true);
