// Tap's controller (games/tap/src/main.js): what is drawn after an AR view, the game-over card, pause and resume.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { engine } from "./helpers/engine";

const stubs = {
  "audio.js": "export const play = () => {}; export const unlock = () => {}; export const isMuted = () => false; export const setMuted = () => {};",
  "view2d.js": "export const view2d = () => ({ resize() {}, pickX: () => 0, draw: () => window.__t.drawn.push('2d') });",
  "view3d.js": "export const view3d = () => ({ resize() {}, pickX: () => 0, draw: () => window.__t.drawn.push('3d'), renderer: { xr: { isPresenting: false }, setAnimationLoop() {} } });",
  "xr.js": "export const quickLook = async () => 'blob:x'; export const xrSupport = async () => ({ ar: true }); export const setupXR = (o) => (window.__t.xr = o, { start() {}, frame() {} });",
  "bridge.js": "export const loadBests = async () => ({}); export const finish = async () => false; export const inUtopia = () => false; export const invite = async () => ''; export const topScores = () => new Promise((ok) => window.__t.tops.push(ok));",
};
const settle = () => new Promise((r) => setTimeout(r, 30));
async function tap(game: string, query = "") {
  const t = { drawn: [] as string[], tops: [] as ((v: unknown[]) => void)[], xr: null as any };
  const w = await engine("tap", stubs, { __t: t, matchMedia: () => ({ matches: false, addEventListener() {} }) }, `?clock=manual&game=${game}${query}`);
  const $ = (id: string) => w.document.getElementById(id)!;
  const click = async (id: string) => (void $(id).click(), await settle());
  const die = async () => { w.__tap.press(0); w.__tap.S.over = true; w.__tap.advance(2); await settle(); };
  return { w, t, $, click, die, app: w.__tap.app };
}

describe("Tap", () => {
  it("draws the game in AR started from the 2D view", async () => {
    const { w, t, click } = await tap("kite-gust");
    await click("btn-ar");
    t.xr.changed(true);
    await settle();
    t.drawn.length = 0;
    w.__tap.advance(0.1);
    expect(t.drawn).toContain("3d");
  });
  it("goes back to the player's own view after View in your room", async () => {
    const { t, $, click, w } = await tap("kite-gust");
    w.HTMLAnchorElement.prototype.click = () => {};
    await click("btn-ql");
    t.drawn.length = 0;
    w.__tap.advance(0.1);
    expect([$("c2").hidden, t.drawn.at(-1)]).toEqual([false, "2d"]);
  });
  it("leaves a new run alone when the last one's scores arrive late", async () => {
    const { t, $, click, die, app } = await tap("kite-gust");
    await die();
    await click("again");
    t.tops.at(-1)!([]);
    await settle();
    expect([app.screen, $("screen").hidden]).toEqual(["play", true]);
  });
  it("still ends the run when help was opened as it died", async () => {
    const { w, click, app } = await tap("kite-gust");
    w.__tap.press(0);
    w.__tap.S.over = true;
    await click("btn-help");
    await click("go");
    w.__tap.advance(2);
    expect(app.screen).toBe("over");
    expect(w.document.getElementById("again")).toBeTruthy();
  });
  it("still offers Play again when help was opened from the game-over card and closed", async () => {
    const { $, click, die } = await tap("kite-gust");
    await die();
    await click("btn-help");
    await click("go");
    expect([$("screen").hidden, !!$("again")]).toEqual([false, true]);
  });
  it("writes a friend's score as text", async () => {
    const { t, $, die } = await tap("kite-gust");
    await die();
    t.tops.at(-1)!([{ name: "Friend", value: "<img src=x>" }]);
    await settle();
    expect([$("screen").querySelector("img"), $("screen").querySelector(".top b")!.textContent]).toEqual([null, "<img src=x>"]);
  });
  it("the hub's view button names the view it switched to, the first time too", async () => {
    const { $, click } = await tap("");
    expect($("hub-view").textContent).toBe("2D view");
    await click("hub-view");
    expect($("hub-view").textContent).toBe("3D view");
  });
  it("lets go of a held ball when the game is paused", async () => {
    const { w, click } = await tap("moonvine");
    w.__tap.press(0);
    w.__tap.advance(0.2);
    await click("btn-pause");
    expect(w.__tap.S.held).toBe(false);
  });
  it("takes touches on the empty camera area in AR, where pinch and drag are read", async () => {
    const { w, $ } = await tap("kite-gust");
    w.document.head.appendChild(w.document.createElement("style")).textContent = readFileSync("games/tap/src/style.css", "utf8");
    w.document.body.classList.add("in-ar");
    expect(w.getComputedStyle($("ui")).pointerEvents).toBe("auto");
  });
});
