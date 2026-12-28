import type { UtopiaPackage } from "./package";
import { isOurs, library } from "@utopia/util/libraryPort";
import { FORM } from "@utopia/util/keys";
import { ls } from "@utopia/util/store";
import { mayOpen } from "@utopia/net/rules";
import { workOf } from "@utopia/net/manage";
/** Whether an app is locked and shut right now (sync/applock.ts sets the real checks). Here so home.ts, search and the AI can ask without loading device auth. */
let check: (id: string) => boolean = () => false, lockedCheck: (id: string) => boolean = () => false;
/** Shut by a lock, or closed by whoever manages this device (ADR 0172). */
export const isShut = (id: string) => check(id) || (ownLock(id) && !opened.has(id)) || !mayOpen(id) || (!!away && SHUT[away](id));
let away: "kept" | "car" | undefined;
/** `f` for what is shown outside Utopia: an app that may not be shown there counts as shut in all it reads on the way. */
export const outside = <T,>(at: "kept" | "car", f: () => T): T => { const was = away; away = at; try { return f(); } finally { away = was; } };
/** Locked at all, open or not. */
export const isLocked = (id: string) => lockedCheck(id) || ownLock(id);
/** Not to be read where apps stand side by side (Home, its widgets, search): a lock counts there while the app is open too, since the app switcher keeps a picture of it. */
export const isPrivate = (id: string) => isShut(id) || isLocked(id);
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
/** Whether `locked` on this app's rows is a lock: only an app that asks for the device's check can open one again. In any other it is a plain field (a door). An app that isn't here: a lock. */
const locksRows = (id: string) => { const p = library.get(id); return !p || asksCheck(p) || ls()?.getItem(`utopia:rowLock:${id}`) != null; };
/** The app has the `unlock` native in an action, or in the code of a page of its own. */
const asksCheck = (p: UtopiaPackage) => {
  let on = locking.get(p);
  if (on === undefined) {
    on = false;
    JSON.stringify(p, (_, v) => { on ||= typeof v === "string" ? /\bnative\b/.test(v) && /\bunlock\b/.test(v) : v?.native === "unlock" || (v?.op === "native" && v.name === "unlock"); return v as unknown; });
    locking.set(p, on);
  }
  return on;
};
/** Before another file takes this id, or `was`'s data: its locked rows stay locked, though the new one may not ask for the check. */
export const keepRowLock = (id: string, was: UtopiaPackage | null) => { if (was && asksCheck(was)) ls().setItem(`utopia:rowLock:${id}`, "1"); };
const locking = new WeakMap<UtopiaPackage, boolean>(), shutRow = (r: unknown) => (r as { locked?: unknown } | null)?.locked === true;
/** An app's rows without those a person locked one by one (a note, a journal entry). */
export const openRows = <R,>(rows: R[], app: string) => (rows.some(shutRow) && locksRows(app) ? rows.filter((r) => !shutRow(r)) : rows);
/** Whether any list here has an entry locked one by one: what is sent off says that it leaves them out. */
export const hasLocked = (app: string, d: object | null | undefined) => Object.values(d ?? {}).some((l) => Array.isArray(l) && openRows(l, app).length < l.length);
/** What takes an app's lists' place (a file, a link), with the locked entries that are there: whatever was sent never had them, so it can't mean to delete them. One it names by id is its own. */
export const keepLocked = <T extends object>(app: string, had: object | null | undefined, next: T): T => {
  const out = { ...next } as Record<string, unknown>;
  for (const [k, l] of Object.entries(had ?? {})) if (Array.isArray(l) && hasLocked(app, { l })) {
    const now = (Array.isArray(out[k]) ? out[k] : []) as { id?: unknown }[], ids = new Set(now.map((r) => r?.id));
    out[k] = [...now, ...l.filter((r) => shutRow(r) && (r.id == null || !ids.has(r.id)))];
  }
  return out as T;
};

/** Where something of an app can be shown outside its own screen (ADR 0188). "here": another screen of Utopia, now. "app:<id>": that other app. "ai": a model or an outside agent. "sent": a file, link or page the person sends off.
 * "kept": a copy that stays outside Utopia (a notification, widget, phone search, calendar, watch), so a lock counts also while the app is open. "car": the same on a screen of this device, so a managed app may show. */
export type Place = "here" | "ai" | "sent" | "kept" | "car" | `app:${string}`;
const SHUT: Record<string, (id: string) => boolean> = { here: () => false, sent: () => false, ai: () => true, car: isLocked, kept: (id) => isLocked(id) || workOf(id) };
/** ai.ts says what a model may not have; until then, nothing goes to one. */
export const setAiCheck = (f: (id: string) => boolean) => void (SHUT.ai = f);
/** The one gate: may this app, or this row of it, be shown at this place now? No for an app that isn't here or a place it doesn't know; yes for what Utopia itself says. */
export function mayShow(app: string, at: Place, row?: unknown): boolean {
  if (isOurs(app) || (["", "utopia", "shell"].includes(app) && !library.get(app))) return true;
  const shut = at.startsWith("app:") ? workOf(app, at.slice(4)) : (SHUT[at]?.(app) ?? true);
  return !!library.get(app) && !shut && !isShut(app) && openRows([row], app).length > 0;
}
/** An app's data as it may be shown there: nothing, or its lists without the entries locked one by one, and no screen state, where an opened entry's text lies. Never to be saved. */
export const showData = <T extends object>(app: string, at: Place, d: T | null | undefined): T | undefined =>
  d && mayShow(app, at) ? (Object.fromEntries(Object.entries(d).flatMap(([k, v]) => (FORM.has(k) ? [] : [[k, Array.isArray(v) ? openRows(v, app) : v]]))) as T) : undefined;
