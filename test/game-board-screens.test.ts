// Board's controller (games/board/src/main.js): taps, the screens after a game, and what a room on screen may and may not overwrite.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { engine } from "./helpers/engine";

const any = "const any = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : any()), apply: () => any() });";
const stubs = {
  "audio.js": `${any} export const sfx = any(); export const unlockAudio = () => {}; export const isMuted = () => false; export const setMuted = () => {};`,
  "scene.js": `${any} export const createScene = any; export const DEFAULT_COLORS = ["#111111","#222222","#333333","#444444"]; export const SEAT_COLORS = DEFAULT_COLORS; export const SEAT_NAMES = ["A","B","C","D"];`,
  "scene3d.js": `${any} export const createBoard3D = any;`, "ar.js": `${any} export const setupAR = any;`, "xr.js": `${any} export const setupXR = any;`,
  "bridge.js": "const B = window.__B; export const identity = () => B.me; export const { adopt, save, load, score, scores, standalone, currentRoom, openRoom, newCode, live } = B;",
  "board:worker": 'export default "";',
};

async function board(extra: Record<string, unknown> = {}) {
  const B = { me: { id: "me", name: "Me" }, saved: [] as any[], adopt() {}, save: async (d: unknown) => void B.saved.push(JSON.parse(JSON.stringify(d))), load: async () => null, score: vi.fn(async () => {}), scores: async () => [], standalone: () => true, currentRoom: async () => null, openRoom: async () => null, newCode: () => "TIDE-AAAA", live: () => undefined, ...extra };
  const w = await engine("board", stubs, { __B: B, matchMedia: () => ({ matches: false, addEventListener() {} }) });
  const app = w.__bi.app, games = w.__bi.games as { id: string }[];
  const click = (sel: string) => w.document.querySelector<HTMLElement>(sel)!.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  const pick = (id: string) => (app.picked = games.find((g) => g.id === id));
  const tap = (cell: number) => click(`#board2d [data-c="${cell}"]`);
  return { w, B, app, click, pick, tap, has: (sel: string) => !!w.document.querySelector(sel) };
}
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("Four in a Row", () => {
  it("drops a disc in the column that was tapped, wherever in it", async () => {
    const { app, click, pick, tap } = await board();
    pick("four-in-a-row");
    click('[data-a="pass"]');
    click('[data-a="go"]');
    tap(0 + 7 * 2);
    await settle();
    expect(app.state.moves).toHaveLength(1);
  });
});

/** A room that is already there, as `Bridge.openRoom` hands one over. */
function room(doc: any) {
  let on: ((d: unknown) => void) | undefined;
  const r = { doc, id: doc.id, closed: false, left: false, get: () => r.doc, subscribe: (f: typeof on) => ((on = f), () => (on = undefined)), update: async (f: (d: any) => any) => ((r.doc = f(r.doc) || r.doc), on?.(r.doc), r.doc), invite: () => "", close: () => ((r.closed = true), (on = undefined)), leave: async () => void ((r.left = true), (on = undefined)), push: (d: any) => ((r.doc = d), on?.(d)) };
  return r;
}
const game = (id: string) => JSON.parse(readFileSync(`games/board/games/${id}.board.json`, "utf8"));
const players = [{ id: "me", name: "Me", ts: 1 }, { id: "pfriend", name: "Friend", ts: 2 }];
const finished = () => ({ v: 1, id: "TIDE-DONE", game: game("tic-tac-toe"), seed: 1, status: "done", max: 2, players, n: 2, turnsEach: 9, moves: [0, 3, 1, 4, 2].map((c, i) => [[c], players[i % 2]!.id, 10 + i]) });
const lobby = (extra: object = {}) => ({ v: 1, id: "TIDE-LOBB", game: game("tic-tac-toe"), seed: 1, status: "lobby", max: 2, players, n: 0, turnsEach: 0, moves: [], ...extra });
async function inRoom(doc: any, extra: Record<string, unknown> = {}, saved: object = {}) {
  const r = room(doc);
  const g = await board({ load: async () => ({ v: 1, lastRoom: doc.id, ...saved }), openRoom: async () => r, ...extra });
  g.click('[data-a="rejoin"]');
  await settle();
  return { ...g, r };
}
const later = () => new Promise((r) => setTimeout(r, 1300));

describe("a room and the screens after it", () => {
  it("Leave room in the lobby takes the player out of it first, so the host can't start with someone who is gone", async () => {
    const seen: string[][] = [], { r, click, app, has } = await inRoom(lobby()), was = (r as any).leave;
    (r as any).leave = () => (seen.push(r.doc.players.map((p: { id: string }) => p.id)), was?.());
    click('[data-a="leave"]');
    await settle();
    expect(seen).toEqual([["pfriend"]]);
    expect([app.room, app.doc, has('[data-a="online"]')]).toEqual([null, null, true]); // the menu, and nothing drawn over it
  });
  it("Menu after a finished online game lets the room go, so it cannot overwrite the next board", async () => {
    const { r, click, app } = await inRoom(finished());
    await later();
    click('[data-a="menu"]');
    expect([r.closed, app.doc]).toEqual([true, null]);
  });
  it("Main menu from the pause screen forgets the room's document, so coming back clears the joining card", async () => {
    const { click, app } = await inRoom({ ...finished(), status: "play", moves: [] });
    click("#btn-menu");
    click('[data-a="menu"]');
    expect(app.doc).toBeNull();
  });
  it("counts a finished room once, however often it is opened again", async () => {
    const first = await inRoom(finished());
    expect(first.app.profile.games).toBe(1);
    const again = await inRoom(finished(), {}, { profile: JSON.parse(JSON.stringify(first.app.profile)) });
    expect(again.app.profile.games).toBe(1);
    expect(again.B.score).not.toHaveBeenCalled();
  });
  it("writes another player's AI level as text", async () => {
    const { w } = await inRoom(lobby({ players: [players[0], { id: "x", name: "Bot", ts: 2, ai: "<img src=x onerror=1>" }] }));
    expect(w.document.querySelector(".plist img")).toBeNull();
  });
});

describe("the menu", () => {
  const live = { live: () => ({ on: () => () => {}, host: async () => ({ code: "C" }), layout: async () => {}, send: async () => {}, close: async () => {} }) };
  it("offers phones as hands only for games that can send hands a layout", async () => {
    const { has, click, pick, app } = await board(live);
    expect(has('[data-a="live"]')).toBe(true);
    pick("tic-tac-toe");
    click(`[data-seg=game] [data-v="tic-tac-toe"]`);
    expect([app.picked.id, has('[data-a="live"]')]).toEqual(["tic-tac-toe", false]);
  });
  it("keeps the saved game when loading it failed", async () => {
    const { B, click } = await board({ load: async () => { throw new Error("no"); } });
    click('[data-a="pass"]');
    click('[data-a="go"]');
    await settle();
    expect(B.saved).toEqual([]);
  });
});
