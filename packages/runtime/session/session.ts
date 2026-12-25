import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import type { z } from "zod";
import type { sessionDoc } from "../../../contracts/schemas";
import type { A2uiFunction } from "@utopia/a2ui";
import { needOf, type Need } from "@utopia/runtime/session/carrier";
import type { Share, Slice } from "@utopia/runtime/session/shared";
import type { Phase, SessionDef } from "@utopia/spec/src/parts";
import { isObj } from "@utopia/util/obj";
export type { SessionDef };

/**
 * Resumable sessions (docs/guide/sessions.md): the one small runtime behind games, stories, quests and any "take turns, keep every step" app.
 * An app declares `utopia.session` (phases, rounds, players); its data holds two lists, `sessions` (id, seed, players) and `moves`
 * (one row per step, only ever added). The state of a session is never stored: it is a pure fold of the moves, in one total order
 * (step number, then player, then id), so every device that holds the same rows shows the same state, and replaying from the seed gives it again.
 * Nothing is deleted: a move that does not fit (out of turn, twice, after the end) is listed as `rejected` with its reason, never dropped.
 */
/** `round` and `phase` are filled in on the accepted moves: where in the session each one landed. */
export type Move = { id: string; sid?: string; n?: number; by?: string; type?: string; data?: string; at?: string; round?: number; phase?: string };
type Rejected = { id: string; by: string; why: string };
export type State = {
  sid: string; seed: string; players: string[]; step: number; round: number; rounds: number; phase: string; label: string; turns: Phase["turns"];
  /** whose move it is (turn-taking phases only) */ player: string;
  /** who still has to move this phase */ waiting: string[]; done: boolean;
  accepted: Move[]; rejected: Rejected[]; last: Move | null;
  /** how many accepted moves have each `type`: flags, tags, clues found */ tags: Record<string, number>;
};

const TURNS = ["each", "all", "one"] as const;
/** The default names of the two lists a session lives in. */
const sessionLists = (def: Partial<SessionDef>) => ({ sessions: def.lists?.sessions ?? "sessions", moves: def.lists?.moves ?? "moves" });

const rows = (v: unknown): Move[] => (Array.isArray(v) ? v.filter(isObj) as Move[] : []);
const text = (v: unknown) => (v == null ? "" : String(v));
const lt = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0); // code units, not locale: every device orders alike
/** The one order every device uses. */
export const ordered = (moves: Move[]) => [...new Map(moves.map((m) => [m.id, m])).values()].sort((a, b) => (Number(a.n) || 0) - (Number(b.n) || 0) || lt(text(a.by), text(b.by)) || lt(text(a.id), text(b.id)));
/** "Ann, Ben" or ["Ann","Ben"] → ["Ann","Ben"], each name once. */
const names = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : text(v).split(",")).map((s) => text(s).trim()).filter(Boolean))];

/** The state after the first `upTo` accepted moves (all of them without it). Pure: the same rows and seed give the same state anywhere. */
export function fold(def: SessionDef, sid: string, seed: string, players: string[], moves: Move[], upTo?: number): State {
  const phases = def.phases, rounds = Math.max(1, def.rounds ?? 1), accepted: Move[] = [], rejected: Rejected[] = [], tags: Record<string, number> = {};
  let round = 1, pi = 0, turn = 0, done = false, moved = new Set<string>();
  for (const m of ordered(rows(moves).filter((x) => x.sid === sid))) {
    if (upTo !== undefined && accepted.length >= upTo) break;
    const by = text(m.by), ph = phases[pi], no = (why: string) => void rejected.push({ id: m.id, by, why });
    if (done) { no("the session is over"); continue; }
    if (!players.includes(by)) { no("not a player"); continue; }
    if (ph.turns === "each" && by !== players[turn]) { no(`it was ${players[turn]}'s turn`); continue; }
    if (ph.turns === "all" && moved.has(by)) { no("already moved this phase"); continue; }
    accepted.push({ ...m, round, phase: ph.id });
    moved.add(by);
    if (m.type) tags[m.type] = (tags[m.type] ?? 0) + 1;
    if (ph.turns === "each") turn++;
    if (ph.turns === "one" || (ph.turns === "each" && turn >= players.length) || (ph.turns === "all" && moved.size >= players.length)) {
      moved = new Set(); turn = 0;
      if (++pi >= phases.length) { pi = 0; if (++round > rounds) { done = true; round = rounds; } }
    }
  }
  const ph = phases[pi];
  return {
    sid, seed, players, step: accepted.length, round, rounds, phase: ph.id, label: ph.label ?? ph.id, turns: ph.turns, done,
    player: !done && ph.turns === "each" ? players[turn] ?? "" : "", waiting: done ? [] : ph.turns === "each" ? [players[turn] ?? ""] : ph.turns === "all" ? players.filter((p) => !moved.has(p)) : [],
    accepted, rejected, last: accepted[accepted.length - 1] ?? null, tags,
  };
}

/** A whole number 1..sides from the seed and a label: the same everywhere, in any order of asking. (Plain modulo: a bias under 1e-7 for a die, not for a lottery.) */
export const roll = (seed: string, label: string, sides: number) => { const h = sha256(utf8ToBytes(`${seed}\n${label}`)); return ((((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0) % Math.max(1, Math.floor(sides))) + 1; };
/** A fair shuffle of a list from the seed and a label (Fisher–Yates over the same hash stream). */
export function shuffle<T>(seed: string, label: string, items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = roll(seed, `${label}#${i}`, i + 1) - 1; [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** What `check()` says about a `utopia.session` block and the actions around it (no moves are ever removed, rewritten or reset). */
export function sessionProblems(def: unknown, actions: unknown, used: boolean, lists?: Record<string, unknown>): string[] {
  if (def === undefined) return used ? ["session functions need a `utopia.session` block"] : [];
  if (!isObj(def)) return ["session: must be an object {phases, rounds, players}"];
  const out: string[] = [], { phases, rounds, players } = def as Record<string, unknown>;
  if (!Array.isArray(phases) || !phases.length || phases.length > 12) return ["session.phases: 1 to 12 phases, each {id, turns}"];
  const ids = new Set<string>();
  phases.forEach((p, i) => {
    if (!isObj(p) || typeof p.id !== "string" || !/^[a-z][a-z0-9-]*$/.test(p.id)) return void out.push(`session.phases[${i}]: id must be a kebab-case word`);
    if (ids.has(p.id)) out.push(`session.phases: "${p.id}" twice`);
    ids.add(p.id);
    if (!(TURNS as readonly unknown[]).includes(p.turns)) out.push(`session.phases "${p.id}": turns must be ${TURNS.join(", ")}`);
  });
  if (rounds !== undefined && !(Number.isInteger(rounds) && (rounds as number) >= 1 && (rounds as number) <= 10000)) out.push("session.rounds: a whole number from 1 to 10000");
  if (players !== undefined) {
    const { min, max } = isObj(players) ? players : ({} as Record<string, unknown>), ok = (n: unknown) => n === undefined || (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 24);
    if (!isObj(players) || !ok(min) || !ok(max) || (typeof min === "number" && typeof max === "number" && min > max)) out.push("session.players: {min, max}, whole numbers from 1 to 24, min not above max");
  }
  const own = sessionLists(def as SessionDef), has = (k: string) => !lists || k in lists;
  if (!has(own.sessions) || !has(own.moves)) out.push(`session: the app needs the lists "${own.sessions}" and "${own.moves}" (declare them under \`lists\` or start them in the data)`);
  // History is kept: moves are only added to. Rewriting or emptying them would lose a step for every device that syncs.
  const hit = (k: unknown) => typeof k === "string" && (k === `/${own.moves}` || k.startsWith(`/${own.moves}/`));
  JSON.stringify(actions ?? {}, (_, v) => { if (isObj(v) && ["set", "remove", "reset", "patch", "move", "toggle", "inc"].some((op) => hit(v[op]))) out.push(`session: an action changes the "${own.moves}" list; moves are only added, never removed or rewritten (a mistake is a new move)`); return v; });
  return [...new Set(out)];
}

const str = (v: unknown) => text(v);
/** Session functions for apps: `utopia.session` is mounted at /$session beside the data (as the model is at /$model). */
export const sessionFunctions: Record<string, A2uiFunction> = {
  /** The state of a session, folded from its moves; `upTo` looks at an earlier step (nothing is changed). */
  sessionState: { returnType: "any", run: ({ session, moves, upTo }, ctx) => {
    const def = (ctx?.data as { $session?: SessionDef } | undefined)?.$session, s = isObj(session) ? session : {};
    return def ? fold(def, str(s.id), str(s.seed), names(s.players), rows(moves), upTo === undefined || upTo === null || upTo === "" ? undefined : Math.max(0, Number(upTo) || 0)) : null;
  } },
  /** The row to add for a move: `{"add": "/moves", "item": {"@call": "sessionMove", "args": {...}}}`. Its id is session, step and player, so one player's one step is one row on every device. */
  sessionMove: { returnType: "any", run: ({ state, by, type, data }) => {
    const s = isObj(state) ? state : {}, n = (Number(s.step) || 0) + 1;
    return { id: `${str(s.sid)}-${n}-${str(by)}`, sid: str(s.sid), n, by: str(by), type: str(type), data: str(data) };
  } },
  /** Rows of a list whose `field` is empty or lists tags (comma-separated) the session already has: choices behind a key, clues behind another clue. `not: true` gives the others. */
  sessionGate: { returnType: "any", run: ({ list, field, state, not }) => {
    const tags = isObj(state) && isObj(state.tags) ? state.tags : {}, f = str(field || "needs");
    return (Array.isArray(list) ? list : []).filter((r) => (!isObj(r) || !text(r[f]) || text(r[f]).split(",").every((t) => (Number(tags[t.trim()]) || 0) > 0)) !== (not === true));
  } },
  /** The first `upTo` accepted moves of a session as rows for a new one (`to`): branch from any step; the old session is left as it was. */
  sessionBranch: { returnType: "any", run: ({ state, to, upTo }) => {
    const s = isObj(state) ? state : {}, n = upTo === undefined || upTo === null || upTo === "" ? Infinity : Number(upTo) || 0;
    return rows(s.accepted).slice(0, n).map((m, i) => ({ id: `${str(to)}-${i + 1}-${text(m.by)}`, sid: str(to), n: i + 1, by: text(m.by), type: text(m.type), data: text(m.data) }));
  } },
  /** A number 1..sides, fixed by the seed and a label (a die that rolls the same on replay). */
  sessionRoll: { returnType: "number", run: ({ seed, label, sides }) => roll(str(seed), str(label), Number(sides) || 6) },
  /** A list shuffled by the seed and a label (a deal that comes out the same on replay). */
  sessionShuffle: { returnType: "any", run: ({ seed, label, list }) => shuffle(str(seed), str(label), Array.isArray(list) ? list : []) },
};

// ---- the one session model (docs/decisions/0043-one-session-model.md): a shared list, a game room and a live room are this document with a different kind and transport.
// One roster and one event log live here; shared.ts, live.ts and the game rooms read and write them, none keeps its own.
export type SessionDoc = z.infer<typeof sessionDoc>;
export type Role = SessionDoc["members"][string]["role"];
/** id → role, public key, name; `pass` is the guest's capability token, sealed to that member's key (tokens.ts). */
/** `offer`: the owner wants to hand the share to this person. `standIn`: may ask to take over. `heir`: a device of the owner's own (named by its device key), takes over at once. */
export type Members = Record<string, { role: Role; key: string; name?: string; pass?: string; offer?: { until: number }; standIn?: true; heir?: string; /** the last order for a managed device (managedRounds.ts) */ order?: string }>;
/** `id` keys the row, so two devices that each add an event both keep it when the lists merge. */
export type SessionEvent = { id: string; seq: number; at: number; by: string; kind: string; data: string };
/** The one place that says who may do what; the signatures in shared.ts enforce it. */
const ACTS = { read: ["owner", "editor", "viewer", "player", "spectator", "screen", "controller"], write: ["owner", "editor", "player"], manage: ["owner"] } as const;
export const can = (role: Role, act: keyof typeof ACTS) => (ACTS[act] as readonly Role[]).includes(role);
/** The roster after `id` is let in (or its role changed), or after it leaves. */
export const admitted = (m: Members | undefined, id: string, e: Members[string]): Members => ({ ...m, [id]: e });
export const left = (m: Members | undefined, id: string): Members => Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k !== id));
/** The log with one event more: the next number, the time, who, what. Never rewritten. */
export const append = (log: SessionEvent[], by: string, kind: string, data = "", at = Date.now()): SessionEvent[] => [...log, { id: `${at}-${by}-${log.length}`, seq: log.length, at, by, kind, data }];
/** The event log of a session: its moves in the one total order, as `{seq, at, by, kind, data}` rows. */
export const logOf = (moves: Move[]): SessionEvent[] => ordered(moves).map((m, seq) => ({ id: m.id, seq, at: Date.parse(text(m.at)) || 0, by: text(m.by), kind: text(m.type) || "move", data: text(m.data) }));
/** A session's document from its parts: the roster, the state slice (the app's own part of the library) and the log. Never holds presence. */
export const docOf = (c: Pick<Share, "code" | "app" | "owner">, part: Slice, kind: SessionDoc["kind"] = "list", log: SessionEvent[] = [], at = 0, need?: Need): SessionDoc =>
  ({ v: 1, id: c.code, app: c.app, kind, transport: needOf(kind, need), owner: c.owner, at, members: part.members ?? {}, state: { app: (part.apps?.[c.app] ?? {}) as never, data: (part.data?.[c.app] ?? null) as never }, ...(log.length && { log: log as never }) });

/** Who is here, on which device, a cursor: kept in memory and sent over the transport, never stored, backed up or synced. Entries not refreshed within `ttl` are gone. */
export function presence<T = unknown>(ttl = 30_000, now = () => Date.now()) {
  const here = new Map<string, { v: T; at: number }>();
  const live = () => { for (const [k, e] of here) if (now() - e.at > ttl) here.delete(k); return here; };
  return { set: (id: string, v: T) => void here.set(id, { v, at: now() }), drop: (id: string) => void here.delete(id), who: () => [...live()].map(([id, e]) => ({ id, ...{ v: e.v } })) };
}
