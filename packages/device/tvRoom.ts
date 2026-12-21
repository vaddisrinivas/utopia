// The TV hosts a live-play room (docs/decisions/0032-play-together-live.md, 0034-tv.md); phones join with the QR code and can act as the remote.
// The lane that builds the WebRTC link calls `registerHost` with its `live.host`; until then the TV says live play isn't here. This file imports none of it.
import { TV_KEYS, type TvKey } from "@utopia/util/tv";

type Player = { id: string; name: string };
/** What the live-play host gives back: a code and link to show, who is in, and the controllers' input. */
export type Room = { code: string; link: string; players(): Player[]; on(event: "join" | "leave" | "input", fn: (e: { from?: string; input?: unknown }) => void): () => void; close(): void };
type Host = (o: { layout: unknown; max: number }) => Promise<Room>;

let host: Host | null = null;
/** Called once by the live-play lane with its host function. */
export const registerHost = (h: Host | null) => void (host = h);
export const canHost = () => !!host;

/** What a controller shows when it is a remote: a d-pad and three buttons (the layout parts of ADR 0032). */
export const REMOTE_LAYOUT = { dpad: true, buttons: ["ok", "back", "menu"] };
/** Starts a room whose controllers are remotes. */
export const hostRoom = (max = 8): Promise<Room> => (host ? host({ layout: REMOTE_LAYOUT, max }) : Promise.reject(new Error("Live play isn't on this build.")));

const DIRS: Record<string, TvKey> = { u: "up", d: "down", l: "left", r: "right" };
/** One controller input (`{ k: "btn", id, down }`, ADR 0032) as a remote key; only a press counts, and anything else is nobody's key. */
export function asKey(m: unknown): TvKey | null {
  const o = m as { k?: unknown; id?: unknown; down?: unknown } | null;
  if (!o || typeof o !== "object" || o.k !== "btn" || o.down === false) return null;
  const id = String(o.id ?? "");
  return DIRS[id] ?? ((TV_KEYS as readonly string[]).includes(id) ? (id as TvKey) : null);
}
