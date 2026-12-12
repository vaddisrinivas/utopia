// The Games hub's logic (src/app/games.tsx): every game of every engine in games/catalog.ts, search and filters, each game's best score and unfinished game
// (read from its engine's save slot), the pins on the home screen, and opening a game in its engine.
import { ENGINES, type CatalogGame, type Engine, type Kind } from "../../games/catalog";
import { read, write } from "../utopia/device";
import { gameId } from "./entry";
import { backendFor } from "./store";

export type Listed = CatalogGame & { engine: Engine; key: string };
export const key = (engine: string, id: string) => `${engine}/${id}`;
/** Every game of every engine, by name. */
export const listed = (engines: Engine[] = ENGINES): Listed[] =>
  engines.flatMap((e) => e.games.map((g) => ({ ...g, engine: e, key: key(e.id, g.id) }))).sort((a, b) => a.name.localeCompare(b.name));

export type Filter = { q: string; kinds: Kind[]; players: "" | "1" | "2" | "3+"; online: boolean };
export const NO_FILTER: Filter = { q: "", kinds: [], players: "", online: false };
/** The games that match: the search in the name, tagline or engine, every chosen kind, the player count, online. */
export function filter(list: Listed[], f: Filter): Listed[] {
  const q = f.q.trim().toLowerCase();
  return list.filter((g) =>
    (!q || `${g.name} ${g.tagline} ${g.engine.name}`.toLowerCase().includes(q)) &&
    f.kinds.every((k) => g.kinds.includes(k)) &&
    (!f.players || (f.players === "1" ? g.players.min <= 1 : f.players === "2" ? g.players.min <= 2 && g.players.max >= 2 : g.players.max >= 3)) &&
    (!f.online || g.online));
}

/** What an engine's save slot says about one game. The Board engine keeps `profile.per[game]` and one unfinished solo game (`solo.game.id`). */
export type Progress = { best?: number; wins: number; games: number; unfinished: boolean };
export function progress(slot: unknown, game: string): Progress {
  const s = (slot ?? {}) as { profile?: { per?: Record<string, { best?: number; wins?: number; games?: number }> }; solo?: { game?: { id?: string } } };
  const p = s.profile?.per?.[game];
  return { best: p?.best, wins: p?.wins ?? 0, games: p?.games ?? 0, unfinished: s.solo?.game?.id === game };
}
/** An engine's save slot, as the hub may read it (the same hidden app the engine's own bridge writes). */
export const slotOf = async (e: Engine): Promise<unknown> => backendFor(gameId(e.entry as Parameters<typeof gameId>[0])).load();
export const progressFor = async (list: Listed[]): Promise<Map<string, Progress>> => {
  const slots = new Map<string, unknown>();
  for (const e of new Set(list.map((g) => g.engine))) slots.set(e.id, await slotOf(e).catch(() => null));
  return new Map(list.map((g) => [g.key, progress(slots.get(g.engine.id), g.id)]));
};

// ---- pins: a pinned game shows on the home screen as its own icon
const PINS = "utopia:pinned-games";
export const pins = (): string[] => read<string[]>(PINS, []);
export const isPinned = (k: string) => pins().includes(k);
export const togglePin = (k: string) => write(PINS, isPinned(k) ? pins().filter((x) => x !== k) : [k, ...pins()]);
export const pinnedGames = (list: Listed[] = listed()) => pins().flatMap((k) => list.find((g) => g.key === k) ?? []);

/** Where the catalog's mirror of an engine is: its signed entry and files (`npx tsx scripts/publish.mts --kind games`). */
export const entryUrl = (e: Engine, base = process.env.EXPO_BASE_URL ?? "") => `${base}/catalog/games/${e.id}/entry.json`;
/** The route that opens a game: its engine's permission screen or the game itself, told which game to start with. */
export const openParams = (g: Listed) => ({ id: gameId(g.engine.entry as Parameters<typeof gameId>[0]), url: entryUrl(g.engine), pick: g.id });
/** Leaves a note in the engine's save slot for the engine to read when it starts: which game to open (the sealed frame has no address to carry it). */
export async function queuePick(g: Listed): Promise<void> {
  const be = backendFor(openParams(g).id), cur = await be.load();
  be.save({ ...(cur && typeof cur === "object" && !Array.isArray(cur) ? cur : { v: 1 }), pick: g.id } as never);
  be.flush();
}
