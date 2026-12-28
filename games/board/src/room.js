// Room state: pure helpers. A room is a small JSON doc (see DESIGN.md); the board is derived by replay.
import { applyMove, compile, isLegal, isOver, newGame, seatToMove, turnsEachOf } from "./rules.js";

export const MAX_PLAYERS = 4;
export const ROOM_BYTES_LIMIT = 64 * 1024;

// A room carries its own copy of the game file, so a friend can join a game they never installed and a running game never changes under its players.
const compiled = new Map();
export const rulesOf = (game) => {
  const k = JSON.stringify(game);
  if (!compiled.has(k)) compiled.set(k, compile(game));
  return compiled.get(k);
};

export function newRoom(id, host, seed, game, now = Date.now()) {
  return { v: 1, id, game, seed: seed >>> 0, status: "lobby", max: Math.min(MAX_PLAYERS, game.players.max), players: [{ id: host.id, name: host.name, ts: now }], n: 0, turnsEach: 0, moves: [] };
}

export const seatOf = (room, playerId) => room.players.findIndex((p) => p.id === playerId);
export const byOf = (room, seat) => (room.players[seat].ai ? "ai" : room.players[seat].id);

/** Add an AI filler or a human to a lobby. Returns a new room (or the same one if it can't). */
export function join(room, player, now = Date.now()) {
  if (room.status !== "lobby" || room.players.length >= room.max || seatOf(room, player.id) >= 0) return room;
  const ts = Math.max(now, (room.left?.[player.id] ?? 0) + 1); // after having left: newer than that
  return { ...room, players: [...room.players, { id: player.id, name: player.name, ts, ...(player.ai ? { ai: player.ai } : {}) }] };
}

/** Out of a lobby. `left` keeps when, so that a friend's older copy doesn't bring the player back. */
export function leave(room, id, now = Date.now()) {
  if (room.status !== "lobby" || seatOf(room, id) < 0) return room;
  const ts = Math.max(now, room.players[seatOf(room, id)].ts);
  return { ...room, left: { ...room.left, [id]: ts }, players: room.players.filter((p) => p.id !== id) };
}

export function start(room) {
  const n = room.players.length;
  if (room.status !== "lobby") return room;
  if (n < room.game.players.min) return room;
  return { ...room, status: "play", n, turnsEach: turnsEachOf(room.game, n) };
}

/** Replay the log into an engine state; moves that don't validate are cut. Returns {state, valid}. */
export function stateOf(room) {
  if (room.status === "lobby") return { state: null, valid: 0 };
  let s = newGame(rulesOf(room.game), room.n, room.seed);
  let valid = 0;
  for (const [cell, by] of room.moves) {
    const seat = seatToMove(s);
    if (seat < 0 || !room.players[seat]) break;
    if (by !== byOf(room, seat) || !isLegal(s, cell, seat)) break;
    s = applyMove(s, cell);
    valid++;
  }
  return { state: s, valid };
}

/** A room with `move` appended by `by`, or null if it isn't that player's legal turn. */
export function addMove(room, cell, by, now = Date.now()) {
  if (room.status !== "play") return null;
  const { state, valid } = stateOf(room);
  if (valid !== room.moves.length) return null;
  const seat = seatToMove(state);
  if (seat < 0 || by !== byOf(room, seat) || !isLegal(state, cell, seat)) return null;
  const moves = [...room.moves, [cell, by, now]];
  return { ...room, moves, status: isOver(applyMove(state, cell)) ? "done" : "play" };
}

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const firstKey = (m) => (m ? [m[2], String(m[1])] : [Infinity, ""]);
const cmpMove = (a, b) => {
  const [ta, ba] = firstKey(a);
  const [tb, bb] = firstKey(b);
  return ta - tb || (ba < bb ? -1 : ba > bb ? 1 : 0);
};

/** When each player last left, from both copies. */
function mergeLeft(a, b) {
  return Object.fromEntries(Object.keys({ ...a, ...b }).sort().map((id) => [id, Math.max(a?.[id] ?? 0, b?.[id] ?? 0)]));
}

/** The players of both lobbies at their first join, without those who left since. */
function mergeLobbies(a, b) {
  const seen = new Map(), left = mergeLeft(a.left, b.left);
  const here = [...a.players, ...b.players].filter((p) => p.ts > (left[p.id] ?? -1));
  for (const p of here) if (!seen.has(p.id) || p.ts < seen.get(p.id).ts) seen.set(p.id, p);
  const players = [...seen.values()].sort((x, y) => x.ts - y.ts || (x.id < y.id ? -1 : 1)).slice(0, a.max);
  return { ...a, ...(Object.keys(left).length && { left }), players };
}

/**
 * Deterministic merge of two copies of the same room. Commutative: merge(a,b) equals merge(b,a).
 * - lobby vs lobby: union of players, without those who left since they joined; a started game beats a lobby;
 * - moves: shared prefix, then the earlier (t, by) wins at a fork; a longer extension wins; invalid tails are cut.
 */
export function mergeRooms(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.id !== b.id) return a;
  if (a.status === "lobby" && b.status === "lobby") return mergeLobbies(a, b);
  const base = a.status === "lobby" ? b : b.status === "lobby" ? a : a.n === b.n && a.players.length === b.players.length ? (JSON.stringify(a.players) <= JSON.stringify(b.players) ? a : b) : a.players.length >= b.players.length ? a : b;
  let i = 0;
  while (i < a.moves.length && i < b.moves.length && eq(a.moves[i][0], b.moves[i][0]) && a.moves[i][1] === b.moves[i][1]) i++;
  let pick;
  if (i === a.moves.length) pick = b.moves;
  else if (i === b.moves.length) pick = a.moves;
  else pick = cmpMove(a.moves[i], b.moves[i]) <= 0 ? a.moves : b.moves;
  // Equal heads keep the earlier timestamp so both sides print the same log.
  const moves = pick.map((m, k) => (k < i ? (a.moves[k][2] <= b.moves[k][2] ? a.moves[k] : b.moves[k]) : m));
  const merged = { ...base, moves };
  const { valid, state } = stateOf(merged);
  const good = moves.slice(0, valid);
  return { ...merged, moves: good, status: state && good.length === moves.length && isOver(state) ? "done" : "play" };
}

/** Which seat should a device act for right now? (A human's own turn, or a pending AI turn.) */
export function pending(room) {
  if (room.status !== "play") return null;
  const { state } = stateOf(room);
  const seat = seatToMove(state);
  return seat < 0 ? null : { seat, player: room.players[seat], state };
}

export const roomBytes = (room) => new TextEncoder().encode(JSON.stringify(room)).length;
