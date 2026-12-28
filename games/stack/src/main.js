// Stack: controller. Menu, one core (rules.js) drawn by the 2D view, the 3D view and AR; saves, scores and a two-player room through the bridge.
// eslint-disable-next-line import/no-unresolved -- a virtual module made by shared/build.mjs: every games/*.stack.json
import games from "engine:games";
import { parseStackGame } from "../schema.ts";
import { tone, isMuted, setMuted } from "../../shared/audio.js";
import { bridge, me } from "../../shared/bridge.js";
import { $, gameCards, h, makeSheet, num, params, pasteBox, toast } from "../../shared/ui.js";
import { setupXR } from "../../shared/xr.js";
import { newStack } from "./rules.js";
import { createView2D, drawMini, drawRows } from "./view2d.js";
import { createView3D } from "./view3d.js";

const qa = (s) => [...document.querySelectorAll(s)];
const set = (k, v) => qa(`[data-k=${k}]`).forEach((e) => (e.textContent = v));
const sheet = makeSheet();
const br = bridge("stack");
let def, core, v2, v3, xr, view = "2d", playing = false, last, room = null, opp = null, got = 0, profile = { best: {}, played: 0 }, sig = "", ended = false;

const SFX = { move: [220, { vol: 0.02 }], rotate: [330], drop: [110, { type: "triangle" }], hold: [440], clear: [660, { to: 990, len: 0.15 }], big: [880, { to: 1320, len: 0.4 }], level: [990, { to: 1480, len: 0.2 }], garbage: [90, { type: "sawtooth", len: 0.25 }], won: [660, { to: 1320, len: 0.5 }], over: [180, { to: 60, len: 0.5, type: "triangle" }] };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

function theme(t) {
  const r = document.documentElement;
  r.dataset.mode = t.mode;
  r.style.setProperty("--accent", t.accent);
  r.style.setProperty("--on-accent", lum(t.accent) > 0.6 ? "#0b1020" : "#ffffff");
  r.style.setProperty("--bg0", t.background[0]);
  r.style.setProperty("--bg1", t.background[1]);
  r.style.setProperty("--bg", t.background[1]);
}

function load(g, seed = Math.floor(Math.random() * 2 ** 31)) {
  def = g;
  theme(g.theme);
  $("#title").textContent = g.name;
  $("#tag").textContent = g.tagline || "";
  document.title = `${g.name} · Stack`;
  core = newStack(g, seed);
  v2 = createView2D($("#c2d"), core);
  if (v3) {
    v3.renderer.setAnimationLoop(null);
    v3.dispose();
    v3.host.replaceChildren();
    xr?.dispose();
    v3 = xr = null; // a new game, a new well
    requestAnimationFrame((n) => frame(n));
  }
  const sprint = g.goal?.clears, timed = g.goal?.timeMs;
  set("goalname", sprint ? "Rows left" : timed ? "Time left" : "Level");
  set("clearname", core.match ? "Gems" : "Rows");
  $("#opp").hidden = !g.versus;
  $("#oppcard").hidden = !g.versus;
  sig = "";
  ended = false;
  if (view === "3d") setView("3d");
}

function hud() {
  const c = core, s = `${c.score}|${c.level}|${c.clears}|${c.hold?.kind}|${c.queue.map((q) => q.kind + (q.colors || "")).join()}|${c.cur?.kind}${c.cur?.colors || ""}|${Math.floor(c.t / 1000)}`;
  if (s === sig) return;
  sig = s;
  const best = Math.max(profile.best[def.id] || 0, c.score);
  set("score", num(c.score));
  set("best", num(best));
  set("level", c.level);
  set("clears", c.clears);
  const left = def.goal?.clears ? Math.max(0, def.goal.clears - c.clears) : def.goal?.timeMs ? Math.max(0, Math.ceil((def.goal.timeMs - c.t) / 1000)) : c.level;
  set("goalval", def.goal?.timeMs ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : left);
  const sec = Math.floor(c.t / 1000);
  set("time", `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`);
  qa("[data-mini=hold]").forEach((e) => drawMini(e, c, c.hold));
  [0, 1, 2].forEach((i) => qa(`[data-mini=n${i}]`).forEach((e) => drawMini(e, c, c.queue[i])));
  xr && (xr.hud.innerHTML = `<span>${num(c.score)}</span><span>${def.goal?.clears ? `${left} rows left` : `Level ${c.level}`}</span>`);
}

function frame(t, xrFrame) {
  const dt = Math.min(50, t - (last ?? t));
  last = t;
  if (playing && !ended) {
    core.tick(dt);
    for (const e of core.drain()) {
      const s = SFX[e];
      s && tone(s[0], s[1]);
      if (e === "big") flash(core.clearing && core.clearing.cells.length >= 4 * core.W ? "Four rows!" : "Big clear!");
    }
    if (core.over) finish();
  }
  hud();
  if (view === "2d" || !v3) v2.draw(dt);
  else (v3.update(dt), xr?.update(xrFrame), v3.render());
  if (opp) drawRows($("#opp"), core, opp.rows);
  if (!v3) requestAnimationFrame((n) => frame(n));
}
function flash(msg) {
  const f = $("#flash");
  f.textContent = msg;
  f.classList.add("on");
  setTimeout(() => f.classList.remove("on"), 700);
}

function setView(v) {
  view = v;
  qa("#views button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  $("#c2d").hidden = v === "3d";
  $("#c3d").hidden = v !== "3d";
  if (v === "3d" && !v3) {
    v3 = createView3D($("#c3d"), core);
    xr = setupXR({
      renderer: v3.renderer, scene: v3.scene, camera: v3.camera, world: v3.world, size: core.W, metres: 0.22, slot: $("#xr"), arLabel: "AR on a table", onError: toast,
      buttons: [["◀", "l", () => core.left()], ["↻", "turn", () => core.cw()], ["▶", "r", () => core.right()], ["⤓", "drop", () => core.hard()], ["Hold", "hold", () => core.holdPiece()]],
      onTap: () => core.cw(), // a tap on the well turns the piece
    });
    v3.renderer.setAnimationLoop(frame); // XR needs its own frame loop; it also draws the 2D view while hidden
  }
}

// ---- the game's lifecycle
function start(seed) {
  load(def, seed ?? (params.get("seed") ? +params.get("seed") : undefined));
  sheet.hide();
  playing = true;
}
async function finish() {
  if (ended) return;
  ended = true;
  playing = false;
  const score = core.final();
  if (!room || opp) {
    profile.played++;
    profile.best[def.id] = Math.max(profile.best[def.id] || 0, score);
    br.save(profile);
    br.score(score);
  }
  if (room) br.put(mine());
  const title = room ? "You lost this one" : core.won ? (def.goal?.clears ? "Finished" : "Time") : "Game over";
  sheet.show(h("h2", {}, title), h("p", { class: "sub" }, def.goal?.clears && core.won ? `${(core.t / 1000).toFixed(1)} seconds` : def.name),
    h("div", { class: "stats" }, ...[[num(score), "score"], [core.clears, core.match ? "gems" : "rows"], [`${Math.floor(core.t / 60000)}:${String(Math.floor(core.t / 1000) % 60).padStart(2, "0")}`, "time"]].map(([n, l]) => h("div", {}, h("b", {}, n), h("span", {}, l)))),
    h("div", { class: "row" }, h("button", { class: "btn primary", "data-a": "again", onclick: () => (room ? menu() : start()) }, room ? "Menu" : "Play again"), h("button", { class: "btn", onclick: menu }, "Games")));
}
function pauseGame() {
  if (!playing || core.over) return;
  core.pause();
  sheet.show(h("h2", {}, "Paused"), h("p", { class: "sub" }, "Take a breath."), h("div", { class: "row" }, h("button", { class: "btn primary", onclick: () => (core.pause(), sheet.hide()) }, "Resume"), h("button", { class: "btn", onclick: menu }, "Menu")));
}

// ---- menu
function menu() {
  playing = false;
  ended = false;
  room && leave();
  const g = def;
  sheet.show(
    h("h1", {}, g.name), h("p", { class: "sub" }, g.tagline || ""),
    h("ul", {}, g.text.rules.map((r) => h("li", {}, r))),
    g.versus
      ? h("div", {}, h("div", { class: "row" }, h("button", { class: "btn primary", "data-a": "host", onclick: host }, "Host a room"), h("button", { class: "btn", "data-a": "practice", onclick: () => start() }, "Practice")),
        h("div", { class: "row" }, h("input", { id: "invite", placeholder: "Paste an invite", "aria-label": "Invite", style: "min-height:44px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--fg);padding:0 12px" }), h("button", { class: "btn", "data-a": "join", onclick: () => join($("#invite").value.trim()) }, "Join")))
      : h("div", { class: "row" }, h("button", { class: "btn primary", "data-a": "play", onclick: () => start() }, `Play${profile.best[g.id] ? ` · best ${num(profile.best[g.id])}` : ""}`)),
    h("h3", { class: "muted", style: "margin-top:18px" }, "Games"),
    gameCards(games, g.id, (x) => (load(x), menu())),
    pasteBox(parseStackGame, (x) => (load(x), menu())),
  );
}

// ---- two players in a room: both boards get the same pieces; rubble crosses over through the room's state (one key per player)
const mine = () => ({ name: me.name, sent: core.sent, over: core.over, score: core.score, rows: core.rows(), ...(room.host ? { host: true, seed: room.seed, start: true } : { ready: true }) });
/** A guest's first write is refused until the host lets them in: say it again while the room has nothing of theirs. */
const askAgain = (state) => { if (room && !room.host && !state[me.id]) br.put({ name: me.name, ready: true }); };
function onRoom(state) {
  askAgain(state);
  const other = Object.entries(state).find(([id, v]) => id !== me.id && v && typeof v === "object");
  if (!other) return;
  opp = other[1];
  $("#oppname").textContent = opp.name || "Opponent";
  set("oppsent", opp.sent || 0);
  if (!playing && room && !ended) {
    if (room.host && opp.ready) begin(room.seed);
    else if (!room.host && opp.host && opp.start) begin(opp.seed);
  }
  if (playing) {
    core.receive(Math.max(0, (opp.sent || 0) - got));
    got = Math.max(got, opp.sent || 0);
    if (opp.over && !core.over) { ended = true; playing = false; br.score(core.final()); sheet.show(h("h2", {}, "You win"), h("p", { class: "sub" }, `${opp.name || "Your friend"} topped out.`), h("div", { class: "stats" }, h("div", {}, h("b", {}, num(core.final())), h("span", {}, "score"))), h("div", { class: "row" }, h("button", { class: "btn primary", onclick: menu }, "Menu"))); }
  }
}
function begin(seed) {
  got = 0;
  load(def, seed);
  sheet.hide();
  playing = true;
  room.tm = setInterval(() => playing && br.put(mine()), 400);
  br.put(mine());
}
async function host() {
  try {
    room = { host: true, seed: Math.floor(Math.random() * 2 ** 31) };
    const invite = await br.host(onRoom);
    sheet.show(h("h2", {}, "Waiting for a friend"), h("p", { class: "sub" }, "Send them this invite. The game starts when they join."), h("textarea", { readonly: true, "aria-label": "Invite", "data-k": "invite" }, invite), h("div", { class: "row" }, h("button", { class: "btn", onclick: () => navigator.clipboard?.writeText(invite).then(() => toast("Copied"), () => {}) }, "Copy"), h("button", { class: "btn", onclick: menu }, "Cancel")));
    $("[data-k=invite]").value = invite;
  } catch (e) { room = null; toast(String(e.message || e).split("\n")[0]); }
}
async function join(invite) {
  if (!invite) return toast("Paste an invite first");
  try {
    room = { host: false };
    await br.join(invite, onRoom);
    sheet.show(h("h2", {}, "Joined"), h("p", { class: "sub" }, "Waiting for the host to start…"));
    br.put({ name: me.name, ready: true });
  } catch (e) { room = null; toast(String(e.message || e).split("\n")[0]); }
}
function leave() {
  clearInterval(room?.tm);
  br.leave();
  room = opp = null;
}

// ---- input: keys, buttons, and touch on the well (tap turns, swipe moves, swipe down drops, hold holds)
const KEYS = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "cw", x: "cw", z: "ccw", ArrowDown: "soft", " ": "hard", c: "holdPiece", Shift: "holdPiece" };
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea")) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === "p" || k === "Escape") return e.preventDefault(), sheet.el.hidden ? pauseGame() : playing && core.paused && (core.pause(), sheet.hide());
  const a = KEYS[k];
  if (!a || !playing) return;
  e.preventDefault();
  if (!e.repeat || ["left", "right", "soft"].includes(a)) core[a]();
});
document.addEventListener("visibilitychange", () => document.hidden && !room && pauseGame());
let rep;
qa(".pad button").forEach((b) => {
  const a = b.dataset.a;
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); playing && core[a](); if (a === "left" || a === "right") (clearInterval(rep), (rep = setInterval(() => core[a](), 110))); });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => clearInterval(rep));
});
{
  const well = $("#well");
  let g = null;
  const cell = () => Math.min(well.clientWidth / core.W, well.clientHeight / core.H);
  well.addEventListener("pointerdown", (e) => {
    if (e.target.closest("#opp") || !playing) return;
    g = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, swiped: false, held: false };
    g.timer = setTimeout(() => g && !g.swiped && ((g.held = true), core.holdPiece()), 450);
  });
  well.addEventListener("pointermove", (e) => {
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) (g.swiped = true), clearTimeout(g.timer);
    while (Math.abs(dx) - g.moved * cell() > cell()) (core[dx > 0 ? "right" : "left"](), g.moved++);
  });
  const end = (e) => {
    if (!g) return;
    clearTimeout(g.timer);
    const dx = e.clientX - g.x, dy = e.clientY - g.y, quick = performance.now() - g.t < 250, was = g;
    g = null;
    if (!playing || was.held) return;
    if (dy > 60 && Math.abs(dy) > Math.abs(dx)) core[quick ? "hard" : "soft"]();
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) core.cw();
  };
  well.addEventListener("pointerup", end);
  well.addEventListener("pointercancel", () => (clearTimeout(g?.timer), (g = null)));
}
qa("#views button").forEach((b) => (b.onclick = () => setView(b.dataset.v)));
$("#b-menu").onclick = menu;
$("#b-sound").onclick = () => (setMuted(!isMuted()), ($("#b-sound").style.opacity = isMuted() ? 0.5 : 1));

// ---- start
(async () => {
  profile = { ...profile, ...(await br.load()) };
  const g = games.find((x) => x.id === params.get("game")) || games[0];
  load(g, params.get("seed") ? +params.get("seed") : undefined);
  if (params.get("view") === "3d") setView("3d");
  if (!v3) requestAnimationFrame((n) => frame(n));
  params.get("play") ? start(params.get("seed") ? +params.get("seed") : undefined) : menu();
  // for the checks: the live game, so a script can read the board and drive it
  window.__eng = { core: () => core, def: () => def, view: () => view, v3: () => v3, xr: () => xr, setView, start, menu, playing: () => playing, room: () => room, opp: () => opp, finish };
})();
