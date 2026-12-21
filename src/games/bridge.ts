// The only way out of a sealed game (docs/decisions/0026-sealed-web-games.md): messages from the frame, each checked against a schema, size-capped and rate-limited,
// then handed to a `Backend` that belongs to this one game. The frame never names a game, an app or a file: what it can reach is decided by who made the bridge.
import { z } from "zod";
import { LIMITS, bytesOf } from "@utopia/spec/src/format";
import { bucket, layoutSchema, type Layout, type Player } from "@utopia/sync/live";

export const SAVE_MAX = bytesOf(LIMITS.gameSaveKB); // bytes of JSON, one slot per game
export const ROOM_MAX = bytesOf(LIMITS.roomKB); // bytes of JSON, a room's shared state
export const ROOM_PEOPLE = 8; // people in one room
const TOP = 20; // scores returned
const MSG_MAX = SAVE_MAX + 4096; // the largest message looked at at all

export type Json = z.infer<ReturnType<typeof z.json>>;
type Score = { name: string; value: number; at: number; me: boolean };
type Room = { state: Json; people: number; host: boolean; waiting: boolean };
/** What a game's bridge may do. One per game: saves, scores and rooms are all keyed by that game (src/games/store.ts). */
export type Backend = {
  save(data: Json): void | Promise<void>;
  load(): Json | null | Promise<Json | null>;
  score(value: number): void | Promise<void>;
  scores(): Score[] | Promise<Score[]>;
  /** Invite for people to share this game's scores with (or "" if nothing is shared yet): see `link`. */
  link(kind: "scores"): Promise<string>;
  join(kind: "scores" | "room", invite: string): Promise<void>;
  room: { create(): Promise<string>; get(): Promise<Room | null>; set(state: Record<string, Json>): Promise<void>; leave(): Promise<void> };
  /** Play together live (ADR 0032): the shell holds the connections; the game gets events (`{ utopia: 1, live: { e, … } }`) and these calls. */
  live?: {
    host(o: { layout?: Layout; max?: number }): Promise<{ code: string; link: string }>;
    join(code: string): Promise<void>;
    input(m: Record<string, Json>): boolean;
    layout(l: Layout, to?: string): void;
    send(data: Json, to?: string): void;
    players(): Player[];
    close(): void;
  };
};

const obj = z.record(z.string(), z.json());
const msg = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("save"), data: z.json() }),
  z.strictObject({ op: z.literal("load") }),
  z.strictObject({ op: z.literal("score"), value: z.number().finite().min(-1e15).max(1e15) }),
  z.strictObject({ op: z.literal("scores") }),
  z.strictObject({ op: z.literal("link") }),
  z.strictObject({ op: z.literal("join"), kind: z.enum(["scores", "room"]), invite: z.string().min(1).max(4000) }),
  z.strictObject({ op: z.literal("room.create") }),
  z.strictObject({ op: z.literal("room.get") }),
  z.strictObject({ op: z.literal("room.set"), state: obj }),
  z.strictObject({ op: z.literal("room.leave") }),
  z.strictObject({ op: z.literal("live.host"), layout: layoutSchema.optional(), max: z.int().min(1).max(32).optional() }),
  z.strictObject({ op: z.literal("live.join"), code: z.string().min(1).max(400) }),
  z.strictObject({ op: z.literal("live.input"), input: obj }),
  z.strictObject({ op: z.literal("live.layout"), layout: layoutSchema, to: z.string().max(40).optional() }),
  z.strictObject({ op: z.literal("live.send"), data: z.json(), to: z.string().max(40).optional() }),
  z.strictObject({ op: z.literal("live.players") }),
  z.strictObject({ op: z.literal("live.close") }),
]);
/** A frame message: `utopia: 1`, a numeric `id` the reply echoes, then the op. */
const envelope = z.object({ utopia: z.literal(1), id: z.int().min(0).max(2 ** 31) }).passthrough();

export type Reply = { utopia: 1; id: number; value?: unknown; error?: string };
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v) ?? "null").length;

/** A message counts only if it came from this game's own frame, whose origin is the opaque "null" of a sandbox without allow-same-origin. */
export const fromFrame = (e: { source: unknown; origin: string }, frame: unknown) => !!frame && e.source === frame && e.origin === "null";

/**
 * A bridge for one game: `handle(raw)` answers every message, never throws, never lets a bad one reach the backend. `limit`: messages per second (a burst of twice that); live calls
 * (a game sends input-rate traffic) have their own, `LIVE_RATE`. A backend with only some parts (the frame holds `live`, the screen the rest) answers the others "Not available here".
 */
export const LIVE_RATE = 240;
export function bridge(backend: Partial<Backend>, limit = 30, now = () => Date.now()) {
  const slow = bucket(limit, now), fast = bucket(LIVE_RATE, now);
  const run = async (m: z.infer<typeof msg>): Promise<unknown> => {
    const be = backend as Backend, live = be.live!;
    switch (m.op) {
      case "save": if (bytes(m.data) > SAVE_MAX) throw new Error("That save is over 1 MB"); return void (await be.save(m.data));
      case "load": return (await be.load()) ?? null;
      case "score": return void (await be.score(m.value));
      case "scores": return (await be.scores()).slice(0, TOP);
      case "link": return be.link("scores");
      case "join": return void (await be.join(m.kind, m.invite));
      case "room.create": return be.room.create();
      case "room.get": return be.room.get();
      case "room.set": if (bytes(m.state) > ROOM_MAX) throw new Error("That room state is over 64 KB"); return void (await be.room.set(m.state));
      case "room.leave": return void (await be.room.leave());
      case "live.host": return live.host({ layout: m.layout, max: m.max });
      case "live.join": return void (await live.join(m.code));
      case "live.input": return live.input(m.input);
      case "live.layout": return void live.layout(m.layout, m.to);
      case "live.send": return void live.send(m.data, m.to);
      case "live.players": return live.players();
      case "live.close": return void live.close();
    }
  };
  return async (raw: unknown): Promise<Reply | null> => {
    const head = envelope.safeParse(raw);
    if (!head.success) return null; // not ours: no reply (nothing to echo)
    const id = head.data.id, fail = (error: string): Reply => ({ utopia: 1, id, error });
    const op = String((head.data as { op?: unknown }).op);
    if (!(op.startsWith("live.") ? fast : slow)()) return fail("Too many messages: slow down");
    let size = 0;
    try { size = JSON.stringify(raw).length; } catch { return fail("Bad message"); }
    if (size > MSG_MAX) return fail("That message is too big");
    const { utopia: _, id: __, ...rest } = head.data as Record<string, unknown>, m = msg.safeParse(rest);
    if (!m.success) return fail("Bad message");
    if (!(m.data.op.startsWith("live.") ? backend.live : backend[(m.data.op.split(".")[0]) as keyof Backend])) return fail("Not available here");
    try {
      return { utopia: 1, id, value: (await run(m.data)) ?? null };
    } catch (e) {
      return fail(String((e as Error)?.message ?? e).split("\n")[0].slice(0, 200));
    }
  };
}
