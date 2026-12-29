// What a shared app's round decides (ADR 0167): who may read on, which notice wins, who loses what. Only calculates: time, lists and keys come in as values;
// shared.ts reads, signs and sends.
import { canon } from "@utopia/util/json";
import { since } from "@utopia/util/time";
import { can, left, type Members } from "./session";
import type { Asks, Head, Open, Share } from "./shared";

const sameCanon = (a: unknown, b: unknown) => canon(a ?? null) === canon(b ?? null);
const writes = (m?: Members[string]) => !!m && can(m.role, "write");

// ---- people
/** Everyone an owner's push may still name owner, except the owner's own device, counts as an editor. */
const demoted = (m: Members, keep: string): Members => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, k !== keep && v.role === "owner" ? { ...v, role: "editor" as const } : v]));
/** The list after this round: what this device changed (`had` to `want`) goes onto the newest one (`held`), the owner's own entry stays, `gone` left. */
export function peopleAfter(p: { had: Members; want: Members; held: Members; gone: string[]; owner: { id: string; key: string; name?: string } }): Members {
  const out = { ...p.held };
  for (const k of new Set([...Object.keys(p.had), ...Object.keys(p.want)])) {
    const a = p.had[k], b = p.want[k], h = p.held[k];
    if (sameCanon(a, b) || (a && !h)) continue; // somebody who is gone since stays gone, also for an old copy of the owner's phone
    if (!b) delete out[k];
    else if (!a || !h) out[k] = b;
    else out[k] = Object.fromEntries(Object.entries<unknown>({ ...h, ...Object.fromEntries(Object.keys({ ...a, ...b }).map((f) => f as keyof typeof a).filter((f) => !sameCanon(a[f], b[f]) && (f !== "pass" || h.role === b.role)).map((f) => [f, b[f]])) }).filter(([, v]) => v !== undefined)) as Members[string]; // only what was changed here: a role given since stays, and a pass for another role is not taken
  }
  const { id, key, name } = p.owner, next: Members = { ...demoted(out, id), [id]: { role: "owner", key, ...(name && { name }) } };
  for (const k of p.gone) delete next[k];
  return next;
}
/** Those who could write and no longer may. */
export const lostWriting = (was: Members, now: Members, me: string) => Object.keys(was).filter((k) => k !== me && writes(was[k]) && !writes(now[k]));
/** The list without the people who go. A guest's pass was for the old code, so nobody keeps one. */
export const staying = (members: Members, without: string[]): Members => Object.fromEntries(Object.entries(without.reduce((m, k) => left(m, k), members)).map(([k, { pass: _, ...m }]) => [k, m]));
/** Somebody who had to go is on the list of the code the share ended on, so they hold it: it has to move once more. */
export const mustMoveOn = (without: string[], members?: Members) => without.some((k) => !!members?.[k]);

// ---- which word counts
type Said = { code: string; head?: Head };
/** A notice counts when its number is above the held one. */
export const noticeCounts = (held: Head | undefined, b?: Said) => !!b?.head && b.head.n > (held?.n ?? 0);
/** The owner's word to itself leads elsewhere: another of its devices moved the share. */
export const leadsAway = (c: { code: string }, held: Head | undefined, b?: Said) => !!b && b.code !== c.code && (b.head?.n ?? 0) > (held?.n ?? 0);
/** The share after following a move to `to`: which code, who owns it, and (on the owner's device) where it came from. */
export function followed(c: Share, to: { code: string; owner?: string }, me: string, members: Members, until: number): Partial<Share> {
  const own = c.role === "owner", role = to.owner === me ? "owner" : own ? "editor" : c.role;
  return { code: to.code, ask: undefined, ...(own && { prev: { code: c.code, members, without: [], until } }), ...(to.owner && { owner: to.owner, role }), ...(to.owner && to.owner !== c.owner && { no: undefined }) }; // a new owner counts its words by its own clock, the same one goes on counting
}
/** A device that joined once more has a new key: whoever let in its older request would wait for one that nobody holds any more. */
const outdated = (a: Asks[string], all: Asks[string][]) => !!a.from?.dev && all.some((b) => b.from?.dev === a.from!.dev && b.from.at > a.from!.at);
/** The asks that still wait for the owner's answer: of each device the newest, and none when that one was taken back. */
export const waiting = (asks: Asks, members: Members): Asks => Object.fromEntries(Object.entries(asks).filter(([k, a]) => !Object.hasOwn(members, k) && !a.leave && !outdated(a, Object.values(asks))));

// ---- what somebody may no longer send
/** The loss of a right is certain when an earlier round already heard of it (`heard`) and the share itself carries the newest list (`there`), so the owner's word and the space agree. Else everything waits. */
export const certain = (heard: boolean, there: string, newest: { members?: Members; head?: Head }) => heard && there === canon([newest.members, newest.head]);
type Side = { d: Record<string, unknown>; rows: Record<string, Record<string, unknown>> };
/** How many fields and rows were changed here since the last round (`was` to `my`) and aren't in the share. */
export function countUnsent(was: Side, my: Side, there: Side, skip: (k: string) => boolean): number {
  const ids = (a: object = {}, b: object = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const cells = ids(was.d, my.d).filter((k) => !skip(k)).flatMap((k) => {
    const [a, b, t] = [was, my, there].map((x) => x.rows[k]);
    return a || b ? ids(a, b).map((id) => [a?.[id], b?.[id], t?.[id]]) : [[was.d[k], my.d[k], there.d[k]]];
  });
  return cells.filter(([a, b, t]) => !sameCanon(a, b) && !sameCanon(b, t)).length;
}

// ---- orders to a managed device (ADR 0172)
/** The orders still without an answer, after `orders` was left for `who`: new ones are added, dropped ones go, the others keep their time. */
export function stillOpen(open: Open[], who: { id: string; key: string }, orders: unknown[], now: number): Open[] {
  const ids = orders.map((o) => (o as { id?: unknown } | null)?.id).filter((x): x is string => typeof x === "string"), mine = open.filter((x) => x.member === who.id);
  return [...open.filter((x) => x.member !== who.id), ...ids.map((order) => mine.find((x) => x.order === order) ?? { member: who.id, key: who.key, order, since: now })];
}
/** How long to wait before asking for an answer again: nothing in the order's first hour, then a twentieth of its age, at most a day. */
const askAgainIn = (age: number) => (age < 36e5 ? 0 : Math.min(864e5, age / 20));
/** The one order whose answer to look for in this round, if any: of those that are due, the one not looked at for longest. */
export const dueOrder = (open: Open[], now: number): Open | undefined => open.filter((x) => x.asked === undefined || since(x.asked, now) >= askAgainIn(x.asked - x.since)).sort((a, b) => (a.asked ?? 0) - (b.asked ?? 0))[0];
