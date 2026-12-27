// Games on this device (docs/decisions/0026-sealed-web-games.md): the pinned files (kept in the device's big-key storage, never in synced app data), what the person agreed to,
// and one backend per game that gives its bridge saves, scores and rooms through hidden apps, so sync, backup and conflict handling work unchanged.
import { relay } from "@utopia/device/relay";
import { randomBytes } from "@noble/hashes/utils.js";
import { b64, unb64 } from "@utopia/util/bytes";
import { defaultRelay } from "@utopia/device/bundle";
import { library, notStored, read, whoAmI, write } from "@utopia/device/device";
import { admit, type Signed } from "@utopia/spec/sign";
import { append, type SessionEvent } from "@utopia/runtime/session/session";
import { joinShare, shareText } from "@utopia/runtime/session/shared";
import { ROOM_MAX, ROOM_PEOPLE, type Backend, type Json } from "./bridge";
import { gameId, hex, MAX_BYTES, parseEntry, type GameEntry } from "@utopia/spec/gameEntry";
import { allowOf, verifyFiles, type Needs } from "./sandbox";
import type { UtopiaPackage } from "@utopia/spec/src/format";
import { netFetch } from "@utopia/net/fetch";
import { mayOpen } from "@utopia/net/rules";
import { UserError } from "@utopia/util/say";
const fetch = netFetch("games");

type Saved = { entry: GameEntry; files: Record<string, string>; reviewed: boolean; signer: string; at: number };
const LIST = "utopia:games", FILES = (id: string) => `utopia:gamefiles:${id}`, OK = (id: string) => `utopia:gameok:${id}`, TAG = "utopia:gametag", MINE = (id: string) => `utopia:gamescores:${id}`;
type Row = { id: string; dev: string; name: string; value: number; at: number };

/** The hidden apps a game keeps: its private save, its scores (shareable with friends) and its room (shared while it lasts). Never listed on home. */
const saveApp = (id: string) => `wg-${id}`;
const scoresApp = (id: string) => `${saveApp(id)}-scores`;
const roomApp = (id: string) => `${saveApp(id)}-room`;

const hiddenPkg = (id: string, what: string): UtopiaPackage => ({ name: `Game ${what}`, description: "Kept for a game: its saves, scores or room. Hidden; sync and backup carry it.", utopia: { v: 1, id, icon: "🎮" }, messages: [] }) as UtopiaPackage;
const ensure = (id: string, what: string) => library.get(id) ?? library.install(hiddenPkg(id, what), ""), part = (id: string) => (library.data(id) ?? {}) as Record<string, Json>;

// ---- the files
const games = (): string[] => read<string[]>(LIST, []);
const saved = (id: string) => read<Saved | null>(FILES(id), null);
export const gameOf = (id: string) => saved(id);
/** The listing of installed games, newest first. */
export const installedGames = () => games().flatMap((id) => { const s = saved(id); return s ? [{ id, entry: s.entry, reviewed: s.reviewed }] : []; });
export const removeGame = (id: string) => { localStorage.removeItem(FILES(id)); write(LIST, games().filter((g) => g !== id)); }; // its saves and scores stay: adding it again finds them

type Get = (url: string) => Promise<Response>;
/** Where a pinned file lives at the source: raw files at the commit, on GitHub, GitLab or Codeberg. */
export function sourceUrl(e: Pick<GameEntry, "repo" | "commit">, path: string): string {
  const [, host, repo] = /^https:\/\/([^/]+)\/(.+)$/.exec(e.repo)!, p = path.split("/").map(encodeURIComponent).join("/");
  return host === "github.com" ? `https://raw.githubusercontent.com/${repo}/${e.commit}/${p}` : host === "gitlab.com" ? `https://gitlab.com/${repo}/-/raw/${e.commit}/${p}` : `https://${host}/${repo}/raw/commit/${e.commit}/${p}`;
}
const dir = (u: string) => u.replace(/[^/]*$/, "");

/**
 * Fetches a game's files once, checks every size and hash, and keeps them only if all match: one that doesn't refuses the whole game. `from` is a mirror folder
 * (a catalog game's `files/`); without it the files come from the pinned commit. `reviewed` is for a game that came signed from a catalog.
 */
export async function addGame(input: unknown, o: { get?: Get; from?: string; reviewed?: boolean } = {}): Promise<string> {
  const entry = parseEntry(input), id = gameId(entry), get = o.get ?? ((u) => fetch(u));
  const signer = admit({ ...entry, name: entry.name } as unknown as Signed, saved(id)?.signer ?? ""); // a signed entry from another publisher than before is refused, like an app
  const files: Record<string, string> = {}, queue = [...entry.files];
  let room = MAX_BYTES;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const res = await get(o.from ? `${o.from}${f.path.split("/").map(encodeURIComponent).join("/")}` : sourceUrl(entry, f.path)).catch(() => null);
      if (!res?.ok) throw new Error(`Couldn't fetch ${f.path}${res ? ` (${res.status})` : ""}. Nothing was added.`);
      if (+(res.headers?.get?.("content-length") ?? 0) > f.bytes) throw new Error(`${f.path} is bigger than the entry says, so nothing was added.`);
      const b = new Uint8Array(await res.arrayBuffer());
      room -= b.length;
      if (room < 0 || b.length !== f.bytes || hex(b) !== f.sha256) throw new Error(`${f.path} doesn't match the hash this game was pinned to, so nothing was added.`);
      files[f.path] = b64(b);
    }
  }));
  const rec: Saved = { entry, files, reviewed: !!o.reviewed && !!signer, signer, at: Date.now() };
  localStorage.setItem(FILES(id), JSON.stringify(rec));
  if (!saved(id)) throw new Error("This device couldn't keep the game's files, so nothing was added.");
  if (!games().includes(id)) write(LIST, [id, ...games()]);
  return id;
}
/** The signed entry of a catalog game and its files folder, fetched, so it can be added. */
export async function fromCatalog(url: string, get: Get = (u) => fetch(u)): Promise<{ entry: unknown; from: string }> {
  const res = await get(url);
  if (!res.ok) throw new Error(`Couldn't load the game's entry (${res.status})`);
  return { entry: await res.json(), from: `${dir(url)}files/` };
}

/** The files as bytes, hashes checked again: what the runtime runs. A change on disk since they were added refuses to run. */
export function filesOf(id: string): { entry: GameEntry; files: Map<string, Uint8Array>; reviewed: boolean } {
  if (!mayOpen(id)) throw new UserError("This app is turned off here");
  const s = saved(id);
  if (!s) throw new Error("This game isn't on this device");
  const files = new Map(Object.entries(s.files).map(([p, d]) => [p, unb64(d)] as const));
  verifyFiles(s.entry, files);
  return { entry: s.entry, files, reviewed: s.reviewed };
}

// ---- what the person agreed to: hosts and needs, asked again when the entry's change
const askKey = (e: GameEntry) => JSON.stringify([e.hosts, !!e.needs.xr, !!e.needs.motion, !!e.needs.fullscreen]);
export const agreed = (id: string, e: GameEntry): Needs | null => { const a = read<{ k: string; needs: Needs } | null>(OK(id), null); return a?.k === askKey(e) ? a.needs : null; };
export const agree = (id: string, e: GameEntry, needs: Needs) => write(OK(id), { k: askKey(e), needs });
export const allowFor = (id: string, e: GameEntry) => allowOf(e.needs, agreed(id, e) ?? {});

// ---- the backend
const NO_RELAY = "Rooms and shared scores need a relay: set up Sync in Settings first";
/** A STUN server the person added for live play (none by default, and nothing baked in). */
export const liveStun = () => read<string>("utopia:livestun", "");
const tag = () => { let t = localStorage.getItem(TAG); if (!t) localStorage.setItem(TAG, (t = hex(randomBytes(8)).slice(0, 12))); return t; };
const last = new Map<string, number>();
let seq = 0; // two scores in one millisecond are two rows
/** Syncs a shared hidden app at most every 1.5 s; its owner lets in whoever asked (up to `cap` people). */
async function pulse(id: string, cap: number, force = false) {
  const c = library.shareOf(id);
  if (!c || (!force && Date.now() - (last.get(id) ?? 0) < 1500)) return;
  last.set(id, Date.now());
  await library.syncShared(id).catch(() => undefined);
  if (c.role !== "owner") return;
  let people = Object.keys(library.sharedBase(id).members ?? {}).length;
  for (const who of Object.keys(library.shareAsks(id))) if (people++ < cap) await library.admit(id, who, "editor").catch(() => undefined);
}

/** One game's saves, scores and rooms. Every call lands in this game's own hidden apps: there is no way to name another. */
export function backendFor(gameKey: string): Backend & { flush(): void } {
  const save = saveApp(gameKey), scores = scoresApp(gameKey), room = roomApp(gameKey);
  let pending: Json | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => { clearTimeout(timer); timer = undefined; if (pending !== undefined) { ensure(save, "saves"); if (library.save(save, { slot: pending }) !== false) pending = undefined; } }; // refused: held, and written at the next flush
  /** Puts this device's own rows (and only those) in the shared list, unless it is still waiting to be let in; says whether that changed it. */
  const settle = () => {
    if (library.shareOf(scores)?.role === "viewer") return false;
    ensure(scores, "scores");
    const have = (part(scores).scores ?? []) as Row[], dev = tag(), own = read<Row[]>(MINE(gameKey), []), next = [...own, ...have.filter((r) => r.dev !== dev)];
    const changed = JSON.stringify(next.map((r) => r.id)) !== JSON.stringify(have.map((r) => r.id));
    if (changed) library.save(scores, { scores: next as unknown as Json[] });
    return changed;
  };
  const appOf = (k: "scores" | "room") => (k === "scores" ? scores : room);
  const hosting = async (c: ReturnType<typeof library.shareOf>) => c && shareText(c);
  return {
    flush,
    save(d) { pending = d; timer ??= setTimeout(flush, 500); }, // a game saving every frame writes twice a second
    load: () => (pending !== undefined ? pending : ((library.data(save)?.slot as Json | undefined) ?? null)),
    score(value) {
      const dev = tag(), at = Date.now(), mine = read<Row[]>(MINE(gameKey), []);
      write(MINE(gameKey), [{ id: `${dev}-${at}-${seq++}`, dev, name: whoAmI(), value, at }, ...mine].sort((x, y) => y.value - x.value).slice(0, 20)); // this device's own best 20, kept here too: a friend not yet let in has its list replaced by the host's
      settle();
      void pulse(scores, 50, true);
    },
    async scores() {
      await pulse(scores, 50);
      if (settle()) await pulse(scores, 50, true);
      const dev = tag();
      return ((part(scores).scores ?? []) as Row[]).sort((x, y) => y.value - x.value || x.at - y.at).slice(0, 20).map((r) => ({ name: String(r.name), value: r.value, at: r.at, me: r.dev === dev }));
    },
    async link() {
      if (!relay()) throw new Error(NO_RELAY);
      ensure(scores, "scores");
      return (await hosting(library.shareOf(scores) ?? (await library.share(scores, relay())))) ?? "";
    },
    async join(kind, invite) {
      const app = appOf(kind), c = joinShare(invite); // throws "That isn't a Utopia share link"
      if (c.app !== app) throw new Error("That invite is for another game");
      if (library.shareOf(app)) { if (kind === "scores") throw new Error("You already share these scores"); await library.leave(app); }
      await library.join(invite, undefined, "merge");
      library.install(hiddenPkg(app, kind === "room" ? "room" : "scores"), ""); // the app file is always this one, whatever the other side sent
    },
    room: {
      async create() {
        if (!relay()) throw new Error(NO_RELAY);
        const had = library.shareOf(room);
        if (had?.role === "owner") return shareText(had);
        if (had) await library.leave(room);
        ensure(room, "room");
        library.save(room, { state: {} });
        return shareText(await library.share(room, relay()));
      },
      async get() {
        const c = library.shareOf(room);
        if (!c) return null;
        await pulse(room, ROOM_PEOPLE);
        const now = library.shareOf(room);
        if (!now) return null;
        return { state: (part(room).state ?? {}) as Json, people: Math.max(1, Object.keys(library.sharedBase(room).members ?? {}).length), host: now.role === "owner", waiting: now.role === "viewer" };
      },
      async set(state) {
        if (!library.shareOf(room)) throw new Error("You aren't in a room");
        await pulse(room, ROOM_PEOPLE, true);
        if (library.shareOf(room)!.role === "viewer") throw new Error("The host hasn't let you in yet");
        if (JSON.stringify(state).length > ROOM_MAX) throw new Error("That room state is over 64 KB");
        const c = library.shareOf(room)!;
        if (library.save(room, { state, log: append(((part(room).log ?? []) as unknown as SessionEvent[]), c.me, "set") as never }) === false) throw notStored(room); // the room is a session: each change is an event in its one log
        await pulse(room, ROOM_PEOPLE, true);
      },
      async leave() { if (library.shareOf(room)) await library.leave(room); },
    },
  };
}

/** An entry someone pasted (or a catalog game's), waiting on its permission screen before anything is fetched: id → `{ entry, from?, reviewed? }`. */
export const held = new Map<string, { entry: unknown; from?: string; reviewed?: boolean }>();
/** What "Add a game" does with pasted JSON: checks it and holds it for the permission screen. Returns the id to open. */
export function paste(text: string): string {
  const entry = parseEntry(text), id = gameId(entry);
  held.set(id, { entry });
  return id;
}
