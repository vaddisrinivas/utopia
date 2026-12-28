// The play screens' capabilities (ADR 0036): games (hub and back seat), game (a game's permission screen), live.room (the TV's room), and joining a live game.
// The sealed frame (src/games) and the room's WebRTC host (utopia/tvRoom) stay code: bridges. These only expose what they know.
import { router } from "expo-router";
import { Share } from "react-native";
import { theme } from "@utopia/theme/theme";
import { asks, parseEntry } from "@utopia/spec/gameEntry";
import { isPinned, listed, openParams, progressFor, queuePick, togglePin, type Progress } from "../../games/hub";
import { addGame, agree, backendFor, fromCatalog, gameOf, held, installedGames, removeGame } from "../../games/store"; import { follows, verify, type Signed } from "@utopia/spec/sign"; import { PUBLISHER } from "@utopia/runtime/toolload";
import { common, joining } from "@utopia/device/play";
export { joining }; // the /play route reads it from here
import { asKey, canHost, hostRoom, type Room } from "@utopia/device/tvRoom";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { tvKey } from "../tvKeys";
import { tell } from "@utopia/util/changes";
import { lazyApp } from "./kit";
import { log } from "@utopia/net/log";
const gamesApp = lazyApp("games");
const backseatApp = lazyApp("backseat");
const gameApp = lazyApp("game");
const liveApp = lazyApp("live");
const joinApp = lazyApp("play");

const line = (e: unknown) => String((e as Error)?.message ?? e).split("\n")[0];

// ---- Games: the hub (every game of every engine) and what is installed here
let prog = new Map<string, Progress>();
const kindsOf = (kinds: string[], online: unknown) => [...kinds, online ? "online" : ""].join(" "); // what the hub's chips search
provide("games", "Every game of every engine with its best score, an unfinished game and its home pin (list), and the games added on this device (mine)", () => {
  const all = listed(), kinds = common(all.map((g) => g.kinds.join(" · "))), how = common(all.map((g) => g.engine.name)), online = common(all.map((g) => !!g.online));
  return {
  list: all.map((g) => {
    const p = prog.get(g.key);
    return {
      key: g.key, name: g.name, tagline: g.tagline ?? "", accent: g.accent ?? theme.color.accent, kinds: kindsOf(g.kinds, g.online),
      meta: [g.kinds.join(" · ") !== kinds && g.kinds.join(" · "), `${g.players.min === g.players.max ? g.players.max : `${g.players.min}–${g.players.max}`} ${w("players")}`, !!g.online && !online && w("online"), g.engine.name !== how && g.engine.name].filter(Boolean).join(" · "),
      played: p?.games ? `${w("Played")} ${p.games} · ${w("won")} ${p.wins}${p.best ? ` · ${w("best")} ${p.best}` : ""}` : "",
      resume: p?.unfinished ? [{ key: g.key }] : [], playKind: p?.unfinished ? "default" : "primary",
      pin: isPinned(g.key) ? w("Unpin from home") : w("Pin to home"),
    };
  }),
  mine: installedGames().map((g) => ({ id: g.id, name: String(g.entry.name ?? g.id) })),
  };
}, { warm: () => progressFor(listed()).then((p) => void (prog = p)) });
ops("games", {
  open: ["Open a catalog game in its engine (Continue and Play are the same)", "key:string", async (a) => {
    const g = listed().find((x) => x.key === a.key);
    if (!g) return;
    await queuePick(g).catch((e: unknown) => log("", "action", `picked game not passed to its engine: ${String(e)}`));
    router.push({ pathname: "/game/[id]", params: openParams(g) });
  }],
  pin: ["Pin a catalog game to the home screen, or unpin it", "key:string", (a) => togglePin(String(a.key))],
  play: ["Open a game added on this device", "id:string", (a) => router.push({ pathname: "/game/[id]", params: { id: String(a.id) } })],
  find: ["Open Discover to find a game", "", () => router.push("/discover")],
  host: ["Make an online room for a game added on this device; returns [{game, text}]: the invite to send", "id:string name:string", async (a) => {
    try { return [{ game: String(a.name), text: await backendFor(String(a.id)).room.create() }]; } catch (e) { throw new Error(line(e)); }
  }, "array"],
  share: ["Share a text (a room's link) with the system's share sheet", "text:string", (a) => void Share.share({ message: String(a.text) })],
});
ops("apps", { open: ["Open an installed app", "id:string", (a) => router.push({ pathname: "/app/[id]", params: { id: String(a.id) } })] });

// ---- Game: its permission screen (what it would like, who made it), then the sealed frame (src/app/game/[id].tsx)
let bad = "";
const ours = (g: NonNullable<ReturnType<typeof gameOf>>) => g.reviewed && follows(PUBLISHER, g.signer);
/** The catalog's entry when it lists other files than the added game has; only our reviewed games are replaced, so another link can't swap one under its saves. */
const newer = (id: string) => { const have = gameOf(id), next = held.get(id); return have && next?.reviewed && ours(have) && JSON.stringify(parseEntry(next.entry).files) !== JSON.stringify(have.entry.files) ? next : undefined; };
/** The added copy's entry, unless a newer one is about to replace it. */
const keptEntry = (id: string) => (newer(id) ? undefined : gameOf(id)?.entry);
provide("game", "A game's permission screen at /game/<id>?url=<entry>: who made it, whether it is reviewed, what it would like to do", (p = {}) => {
  const have = gameOf(p.id), from = held.get(p.id), e = keptEntry(p.id) ?? (from ? parseEntry(from.entry) : null), reviewed = have ? ours(have) : !!from?.reviewed;
  return {
    wait: e ? [] : [{ text: bad || (p.url ? w("Opening…") : w("Game not found.")) }], lost: e || (p.url && !bad) ? [] : [{}], bad: e && bad ? [{ text: bad }] : [],
    entry: e ? [{
      name: e.name, description: e.description, by: `${e.category} · ${e.licence} · ${e.credit}`, repo: `${e.repo} at ${e.commit.slice(0, 7)}`,
      reviewed: reviewed ? [{ text: w("Reviewed") }] : [], unreviewed: reviewed ? [] : [{ text: w("Not reviewed") }],
      asks: asks(e).map((text) => ({ text: `• ${text}` })), warn: reviewed ? [] : [{ text: w("Nobody at Utopia has looked at this game's code. It runs sealed, away from your apps and data, but only play games you trust.") }],
      play: have ? w("Play") : w("Add and play"), remove: have ? [{}] : [],
    }] : [],
  };
}, {
  warm: (p = {}) => (held.has(p.id) || !p.url ? undefined : fromCatalog(p.url, !!gameOf(p.id)).then((got) => void held.set(p.id, { ...got, reviewed: follows(PUBLISHER, String(verify(got.entry as Signed))) }), (e) => void (gameOf(p.id) || (bad = line(e))))),
  reset: () => void (bad = ""),
});
ops("game", {
  go: ["Add the game if it is new, record what it was allowed, and start it", "", async (_a, p = {}) => {
    const next = newer(p.id), from = next ?? held.get(p.id), e = keptEntry(p.id) ?? (from ? parseEntry(from.entry) : null);
    bad = "";
    try {
      if (!e) return;
      if (next || !gameOf(p.id)) await addGame(from!.entry, { from: from!.from, reviewed: from!.reviewed }).catch((err) => { if (!next) throw err; }); // no network: the added copy plays
      agree(p.id, e, e.needs);
      held.delete(p.id);
      router.setParams({ play: "1" });
    } catch (err) { bad = line(err); }
  }],
  remove: ["Remove the game (its saves and scores stay) and go back", "", (_a, p = {}) => (removeGame(p.id), router.back())],
});

// ---- The TV's live room: this screen hosts it while open, phones scan its code
let room: Room | null = null, off: (() => void)[] = [], err = "", gen = 0;
const stop = () => { gen++; off.forEach((f) => f()); off = []; room?.close(); room = null; };
const start = async () => {
  if (room || !canHost()) return;
  const mine = ++gen;
  err = "";
  try {
    const r = await hostRoom();
    if (mine !== gen) return r.close();
    room = r;
    off = [r.on("join", tell), r.on("leave", tell), r.on("input", (e) => { const k = asKey(e.input); if (k) tvKey(k); })]; // a phone's d-pad is the remote
  } catch (e) { if (mine === gen) err = line(e); }
};
provide("live.room", "The TV's live-play room while its screen is open: its code and link, who is in, or why it did not start", () => ({
  off: canHost() ? [] : [{}], fail: canHost() && err ? [{ text: err }] : [], starting: canHost() && !room && !err ? [{}] : [],
  room: room ? [{ link: room.link, code: room.code.replace(/(.{4})(?=.)/g, "$1-"), players: room.players().map((p) => ({ id: p.id, name: p.name })) }] : [],
}), { warm: start, reset: stop });
ops("live", { start: ["Start the room again", "", start], stop: ["Close the room", "", stop] });

// ---- Joining a live game from a scanned link: /play/<code>?relay=
provide("live.join", "Why a live-game link can't be joined, at /play/<code>", (p = {}) => { const j = joining(p); return { bad: typeof j === "string" ? [{ text: j }] : [] }; });

export const games = system("games", gamesApp), backseat = system("backseat", backseatApp), game = system("game", gameApp), live = system("live", liveApp), play = system("play", joinApp);
