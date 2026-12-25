// What the people of a share say to each other beside its content (ADR 0167): the answer to an offer, a stand-in's claim, "I took over". Each word lies in a place that
// only its writer and its reader can work out, whatever code the share is on, signed by its writer. What a word leads to is decided by `judge` and `looked`, which only calculate.
import { hexToBytes } from "@noble/curves/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { shaHex } from "@utopia/util/hash";
import { parseJson } from "@utopia/util/json";
import { UserError } from "@utopia/util/say";
import { keyOf } from "@utopia/spec/sign";
import { holds, sign as sig } from "./invite";
import type { Members } from "./session";
import { can } from "./session";
import { Closed, dh, Moved, space, type Head, heldBy, lastWord, lib, listOf, nextCode, plain, pull, put, readAll, type Choice, type Share, sliceSince, type Slice, type Space, take, tell, untold, type Was, writeAll } from "./shared";
import { staying } from "./shareRules";

/** What one person says to another now; a later word (`no`) replaces it. */
export type Voice = { no: number; /** the answer to the offer that ends then */ offer?: { until: number; yes: boolean }; /** the stand-in asks to take over */ claim?: { at: number }; took?: Took };
/** `list`: the owner's signed list it rests on, which names the one who took over. */
export type Took = { code: string; at: number; list: { members: Members; head: Head } };

const place = (c: Share, other: string, from: string): Space => { const k = dh(c.key, other), f = hexToBytes(from); return { id: shaHex(new Uint8Array([...k, 10, ...f]), 32), key: sha256(new Uint8Array([...k, 11, ...f])) }; };
/** Leaves this device's word for one other person. `owner`: whose share it is about. */
export const speak = (c: Share, to: string, v: Voice, owner = c.owner) => { const signed = JSON.stringify(v); return put(c.relay, place(c, to, keyOf(c.key)), () => ({ signed, sig: sig(c.key, `voice:${owner}:${signed}`) })); };
/** One person's word to this device, if there is one, and which of the `owners` it is about: the one now, the one before a take-over, or one who handed the share over. */
export async function listen(c: Share, from: string, owners = [c.owner]): Promise<(Voice & { of: string }) | undefined> {
  const e = (await pull(c.relay, place(c, from, from))).t as { signed?: string; sig?: string } | undefined, of = owners.find((o) => holds(from, e?.sig, `voice:${o}:${e?.signed}`));
  return of && e?.signed ? { ...parseJson<Voice>(e.signed), of } : undefined;
}

/** Somebody's "I took over", checked: the list it rests on is the owner's, and names them. */
export function tookBy(owner: string, by: string, key: string, t: Took | undefined): Choice | undefined {
  const list = t && listOf(owner, t.list ?? {}), m = list?.members[by];
  if (!t || !list?.head || !m || m.key !== key || !(m.heir || m.standIn) || typeof t.code !== "string" || !t.code) return undefined;
  return { by, key, name: m.name, code: t.code, at: Number(t.at) || 0, n: list.head.n, heir: !!m.heir, heirs: heirsIn(list.members) };
}
export const heirsIn = (members: Members = {}): Members => Object.fromEntries(Object.entries(members).filter(([, m]) => m.heir));

/** What a checked take-over means here. An heir is followed while the owner's key says nothing else; a stand-in only after the wait, and never without this person's yes. */
export function judge(t: Choice, p: { held: number; stillStandIn: boolean; waited: boolean; refused?: string[]; before?: Was; /** it rests on the word of an owner who handed the share over since */ given?: boolean }): "go" | "both" | "choose" | "wait" | "no" {
  if (p.refused?.includes(t.key) || p.before?.by === t.by) return "no";
  if (p.before) return "both"; // a second one took it over too
  if (p.given) return t.heir ? "both" : "no"; // whoever held that owner's device may have handed it over: a person decides
  if (t.heir) return p.held > t.n ? "both" : "go";
  return !p.stillStandIn ? "no" : p.waited ? "choose" : "wait";
}

type Named = { me: string; members: Members; before: Members; was?: Was; now: number };
/** Everybody whose word counts for a share. */
export function voicesOf(p: Named): ({ m: string; key: string } | "owner")[] {
  const named = Object.entries({ ...p.was?.heirs, ...p.before, ...p.members }).filter(([m, x]) => m !== p.me && m !== p.was?.by && (x.heir || x.standIn || p.before[m] || p.was?.heirs[m] || (x.offer && x.offer.until > p.now))).map(([m, x]) => ({ m, key: x.key }));
  return [...named, ...(p.was ? ["owner" as const] : [])];
}
/** Whose word to look for in this round: one a round, in turn, so a share with many named devices costs no more than one with one. */
export function dueVoice({ turn, ...p }: Named & { turn: number }): { m: string; key: string } | "owner" | undefined {
  const all = voicesOf(p);
  return all[turn % (all.length || 1)];
}

/** After a take-over: whether the owner before has spoken since. A person's yes or no ends the question. */
export async function ownerSpoke(c: Share): Promise<boolean> {
  const w = c.was;
  if (!w) return false;
  const b = await lastWord({ ...c, owner: w.owner, no: undefined });
  return !!b && b !== "old" && !!b.head && b.head.n > w.n;
}

type Read = Pick<Awaited<ReturnType<typeof readAll>>, "v" | "old">;
/** What the old place holds, for `on` also where its owner moved it to. When it is closed `v` is nothing, and what is on this device goes on; the apps of a workspace have places of their own, which are read all the same. */
async function readOld(c: Share, part: Slice, apps: string[], on = false, hops = 0): Promise<Read> {
  try { return await readAll(c, space(c.code), heldBy(part), apps); } catch (e) {
    if (e instanceof Moved && on && hops < 8) return readOld({ ...c, code: e.code, owner: e.owner ?? c.owner }, e.members ? { ...part, members: e.members, head: e.head } : part, apps, on, hops + 1);
    if (!(e instanceof Closed || e instanceof Moved)) throw e;
    const old: Read["old"] = [];
    for (const app of apps) old.push([app, await take(c, app, heldBy(part) ?? { members: {} })]);
    return { v: undefined, old };
  }
}
/** Takes everything along from one place of a share to another, with times and deletions. `there`: the list the other place goes by. A place that is gone can't be read any more: then what this device last saw of it counts as changed at `at`, the last moment both places agreed, so what is newer in the other one stays. */
export async function carry(c: Share, to: Share, there: Slice, base: Slice, mine: Slice, apps: string[], at: number): Promise<Slice> {
  const { v, old } = await readOld(c, base, apps, true), other = v ? undefined : (await readOld(to, {}, [], true)).v;
  return writeAll(to, { ...base, members: there.members, head: there.head }, mine, v, old, other ? sliceSince(other, base, at) : undefined);
}
/** This device takes the share over, as heir or stand-in: a new code that only it can work out, itself as the owner, without the owner before and the people in `without`. Everyone else is told. Cut off anywhere, the next try ends on the same code. `at`: where it is now, when its owner handed it on since; `no`: the number of this word. */
export async function takeOver(c: Share, part: Slice, base: Slice, apps: string[], without: string[] = [], now = Date.now(), at: { c: Share; part: Slice; no?: number } = { c, part }): Promise<{ share: Share; base: Slice }> {
  const mine = part.members?.[c.me], old = Object.keys(part.members ?? {}).filter((k) => part.members![k].key === c.owner);
  if (!part.head || !(mine?.heir || mine?.standIn)) throw new UserError("The owner of this share didn't name this device to take it over");
  const members = plain(staying(part.members!, [...old, ...without])), code = nextCode(c, members), { v, old: held } = await readOld(at.c, at.part, apps);
  const share: Share = { relay: c.relay, code, app: c.app, role: "owner", me: c.me, key: c.key, owner: keyOf(c.key), v: 2, ...(c.name && { name: c.name }) };
  const got = await writeAll(share, { ...lib(base), members, head: part.head }, { ...part, members }, v, held);
  await tell(share, { members: got.members!, head: got.head }).catch(untold);
  const word: Voice = { no: at.no ?? now, took: { code, at: now, list: { members: part.members!, head: part.head } } };
  await tellTook(c, part.members!, members, without, word);
  return { share, base: got };
}
/** Everyone who was on the list hears it; the owner before learns who and when, not where. */
async function tellTook(c: Share, all: Members, members: Members, without: string[], word: Voice) {
  for (const [k, m] of Object.entries(all)) if (k !== c.me && !without.includes(k)) await speak(c, m.key, k in members ? word : { ...word, took: { ...word.took!, code: "-" } });
}
/** Goes along with someone who took the share over, with everything that is here and what still came into the old place. `seen`: this device's last look at that. */
export async function goWith(c: Share, t: Choice, base: Slice, mine: Slice, apps: string[], seen = Date.now()): Promise<{ share: Share; base: Slice }> {
  const { both: _b, prev: _p, no: _n, ask: _a, ...rest } = c, share: Share = { ...rest, code: t.code, owner: t.key, v: 2, was: { owner: c.owner, code: c.code, n: Math.max(t.n, base.head?.n ?? 0), by: t.by, heirs: t.heirs } };
  if (!can(base.members?.[c.me]?.role ?? "viewer", "write")) return { share, base };
  return { share, base: await carry(c, share, base, base, mine, apps, Math.min(t.at, seen)) };
}
