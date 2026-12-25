// What one's own devices tell each other about shares (ADR 0167): who holds the owner's key of a share, who would take it over, and what a device did that lasts beyond it.
// The notes travel in the library's snapshot (`notes`), each signed with its device's own key. Whoever reads one asks whether that device is on the list still.
import { passRoots, passSigner } from "@utopia/sync/devicesync";
import { holds, sign } from "@utopia/runtime/session/invite";
import { keyOf } from "@utopia/spec/sign";
import { canon } from "@utopia/util/json";
import { ls } from "@utopia/util/store";
import { read, write } from "./device";

export type Note = { by: string; at: number; sig: string; body: Record<string, unknown> };
const NOTES = "utopia:ownNotes", SEEN = "utopia:ownSeen", KEEP = 60 * 864e5, DEEDS = 300;
const said = (key: string, n: Omit<Note, "sig">) => `note:v1:${key}:${n.by}:${n.at}:${canon(n.body)}`;

/** This device's own key, when it is on the list of one's devices. */
export const deviceKey = () => { const k = passSigner(); return k && passRoots().includes(keyOf(k)) ? k : null; };
export const myDevice = () => { const k = deviceKey(); return k ? keyOf(k) : ""; };
/** On the list of one's own devices. Nothing is known (null) while this device itself isn't on it, or the list can't be read. */
export const listed = (key: string): boolean | null => (deviceKey() ? passRoots().includes(key) : null);

const genuine = (key: string, n: Note | undefined): n is Note => !!n && typeof n.by === "string" && !!n.body && typeof n.body === "object" && holds(n.by, n.sig, said(key, n));
export const allNotes = () => read<Record<string, Note>>(NOTES, {});
/** The notes whose name begins so, with a genuine signature: `[rest of the name, note]`. */
export const notesOf = (start: string) => Object.entries(allNotes()).flatMap(([k, n]) => (k.startsWith(start) && genuine(k, n) ? [[k.slice(start.length), n] as const] : []));
export const noteAt = (key: string) => { const n = allNotes()[key]; return genuine(key, n) ? n : undefined; };
/** Writes a note of this device; the same words again change nothing. False when this device has no key of its own on the list. */
export function leaveNote(key: string, body: Note["body"], now = Date.now()): boolean {
  const k = deviceKey(), had = noteAt(key);
  if (!k) return false;
  if (had?.by === keyOf(k) && canon(had.body) === canon(body)) return true;
  const n = { by: keyOf(k), at: now, body };
  write(NOTES, { ...allNotes(), [key]: { ...n, sig: sign(k, said(key, n)) } });
  return true;
}
export const dropNote = (key: string) => { const { [key]: gone, ...rest } = allNotes(); if (gone) write(NOTES, rest); };

/** What a device did that lasts, newest first, at most so many of each device; older than 60 days they go. */
const isDeed = (k: string) => k.startsWith("deed/");
function pruned(all: Record<string, Note>, now: number): Record<string, Note> {
  const room: Record<string, number> = {}, deeds = Object.entries(all).filter(([k, n]) => isDeed(k) && now - firstSeen(k, now) < KEEP && !!n).sort(([, a], [, b]) => b.at - a.at).filter(([, n]) => (room[n.by] = (room[n.by] ?? 0) + 1) <= DEEDS);
  return Object.fromEntries([...Object.entries(all).filter(([k]) => !isDeed(k)), ...deeds]);
}
/** When this device first saw a note: the time a note claims for itself proves nothing. */
export function firstSeen(key: string, now = Date.now()): number {
  const seen = read<Record<string, number>>(SEEN, {});
  if (seen[key] === undefined) write(SEEN, { ...seen, [key]: now });
  return seen[key] ?? now;
}
/** Takes in the merged notes. A deed that is here never goes because another device left it out: the one that did it might want that. */
export function takeNotes(more: Record<string, Note> | undefined, now = Date.now()) {
  if (!more || typeof more !== "object") return;
  const mine = allNotes(), kept = Object.fromEntries(Object.entries(mine).filter(([k]) => isDeed(k))), all = { ...Object.fromEntries(Object.entries(more).filter(([k, n]) => genuine(k, n))), ...kept };
  Object.keys(all).filter(isDeed).forEach((k) => firstSeen(k, now));
  const next = pruned(all, now), seen = read<Record<string, number>>(SEEN, {});
  if (canon(next) !== canon(mine)) write(NOTES, next);
  const left = Object.fromEntries(Object.entries(seen).filter(([k]) => k in next));
  if (Object.keys(left).length !== Object.keys(seen).length) write(SEEN, left);
}
export const myNotes = () => { const all = allNotes(); return ls().getItem(NOTES) ? all : undefined; };
