// The Tap engine's page: the games hub, the HUD, input (touch, mouse, keys), the render loop (2D canvas or three.js), best scores and challenge links, AR and VR.
// A game is a file in games/ (game.tap); `?game=<id>` opens one on its own. Test hooks: `?clock=manual` (the checks advance time themselves), `?seed=`, `?view=3d`, `?theme=light`.
// eslint-disable-next-line import/no-unresolved -- a virtual module made by build.mjs: every games/*.tap.json
import games from "tap:games";
import { create, laneCount, laneX, press, release, step, view } from "./sim.js";
import { makeFx } from "./fx.js";
import { view2d } from "./view2d.js";
import { view3d } from "./view3d.js";
import * as sound from "./audio.js";
import { finish, inUtopia, invite, loadBests, topScores } from "./bridge.js";
import { resolve } from "./theme.js";
import { quickLook, setupXR, xrSupport } from "./xr.js";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const store = {
  get: (k, d) => {
    try {
      return localStorage.getItem(k) ?? d;
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sealed frame */
    }
  },
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const app = {
  game: null, S: null, th: null, bests: {}, seed: Number(q.get("seed")) || 0,
  d3: (q.get("view") ?? store.get("tap.view", "2d")) === "3d", dark: (q.get("theme") ?? store.get("tap.theme", "dark")) !== "light",
  beat: Number(q.get("beat")) || 0, manual: q.get("clock") === "manual", paused: false, screen: "hub", overT: 0, solo: !!q.get("game"), newBest: false, xrOn: false,
};
const fx = makeFx();
const stage = $("stage"), c2 = $("c2"), c3 = $("c3");
const v2 = view2d(c2);
let v3 = null, xr = null, sup = { ar: false, vr: false, headset: false, phone: false };
let shown = { score: -1, lives: -1, combo: -1, over: null }, w = 1, h = 1;

// ---------- 3D (made on demand) and XR
async function ensure3d() {
  if (v3) return true;
  try {
    v3 = view3d(c3);
    v3.resize(w, h, devicePixelRatio);
    return true;
  } catch {
    toast("3D isn't available on this device");
    return false;
  }
}
async function ensureXR() {
  if (!(await ensure3d())) return null;
  return (xr ??= setupXR({
    v3, root: $("ui"), region: () => view(app.S).cam, inputKind: () => app.game.input.kind,
    press: (lane) => down(lane), release: () => up(), say: toast,
    laneAt: (x) => nearestLane(x),
    changed: (on) => {
      app.xrOn = on;
      document.body.classList.toggle("xr", on);
      $("btn-ar").textContent = on ? "Exit" : "Play in AR";
      setView(on ? "3d" : app.d3 ? "3d" : "2d", true);
      if (!on) resize();
    },
  }));
}

// ---------- theme, size, view
function setTheme() {
  const th = (app.th = resolve(app.game ?? games[0], app.dark)), r = document.documentElement.style;
  r.setProperty("--sky0", th.sky[0]);
  r.setProperty("--sky1", th.sky[1]);
  r.setProperty("--ink", th.ink);
  r.setProperty("--accent", th.accent);
  r.setProperty("--card", th.dark ? "rgba(14,12,32,.62)" : "rgba(255,255,255,.7)");
  r.setProperty("--line", th.dark ? "rgba(255,255,255,.18)" : "rgba(20,16,50,.16)");
  document.body.classList.toggle("light", !th.dark);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", th.dark ? "dark" : "light");
}
function setView(v, quiet) {
  const d3 = v === "3d";
  if (d3 && !v3) return ensure3d().then((ok) => ok && setView("3d", quiet));
  c2.hidden = d3;
  c3.hidden = !d3;
  if (!quiet) {
    app.d3 = d3;
    store.set("tap.view", v);
    $("btn-view").textContent = d3 ? "2D" : "3D";
    $("btn-view").setAttribute("aria-label", d3 ? "Switch to 2D" : "Switch to 3D");
  }
  resize();
  draw();
}
function resize() {
  const r = stage.getBoundingClientRect();
  w = Math.max(1, Math.round(r.width));
  h = Math.max(1, Math.round(r.height));
  v2.resize(w, h, Math.min(devicePixelRatio || 1, 2));
  if (v3 && !v3.xr) v3.resize(w, h, devicePixelRatio || 1);
  draw();
}
new ResizeObserver(resize).observe(stage);

// ---------- HUD
const toastEl = $("toast");
let toastT = 0;
function toast(t) {
  toastEl.textContent = t;
  toastEl.classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove("on"), 2400);
}
const pips = (S) => Array.from({ length: S.g.lives }, (_, i) => `<i class="${i < S.lives ? "on" : ""}"></i>`).join("");
function hud() {
  const S = app.S;
  if (!S) return;
  if (S.score !== shown.score) {
    $("score").textContent = S.score;
    $("score").classList.remove("pop");
    void $("score").offsetWidth;
    $("score").classList.add("pop");
    shown.score = S.score;
    if (app.beat && S.score > app.beat && !app.beaten) ((app.beaten = true), toast("You beat the challenge!"), fx.burst(0, 1, 0, -1, 30, 5));
  }
  if (S.lives !== shown.lives) {
    $("lives").innerHTML = S.g.lives > 1 ? pips(S) : "";
    shown.lives = S.lives;
  }
  if (S.combo !== shown.combo) {
    $("combo").textContent = S.combo > 4 ? `${S.combo} in a row` : "";
    shown.combo = S.combo;
  }
}
const best = () => app.bests[app.game.id] ?? 0;
function sub() {
  $("best").textContent = `Best ${best()}` + (app.beat ? ` · Beat ${app.beat}` : "");
}

// ---------- screens
const screen = $("screen");
function show(html, cls = "") {
  screen.className = cls;
  screen.innerHTML = html;
  screen.hidden = !html;
}
const KIND = { tap: "Tap", hold: "Hold", lanes: "Lanes" };
function hub() {
  app.screen = "hub";
  app.S = null;
  app.game = null;
  setTheme();
  document.body.dataset.screen = "hub";
  $("hud").hidden = true;
  $("coach").hidden = true;
  c2.getContext("2d").clearRect(0, 0, c2.width, c2.height);
  show(
    `<div class="hubhead"><h1>Tap</h1><p>One-touch games. Every one plays in 2D, in 3D and in AR.</p></div><div class="grid">${games
      .map((g, i) => {
        const t = resolve(g, true);
        return `<button class="gcard" data-g="${i}" style="--c0:${t.sky[0]};--c1:${t.sky[1]}"><span class="dots">${t.colors.slice(0, 4).map((c) => `<b style="background:${c}"></b>`).join("")}</span><span class="gname">${esc(g.name)}</span><span class="gtag">${esc(g.tagline ?? "")}</span><span class="gmeta"><em>${KIND[g.input.kind]}</em><span>${app.bests[g.id] ? "Best " + app.bests[g.id] : "New"}</span></span></button>`;
      })
      .join("")}</div><div class="hubfoot"><button class="chip" id="hub-view">${app.d3 ? "3D view" : "2D view"}</button><button class="chip" id="hub-sound">${sound.isMuted() ? "Sound off" : "Sound on"}</button></div>`,
    "hubscreen",
  );
  screen.querySelectorAll(".gcard").forEach((b) => (b.onclick = () => open(games[+b.dataset.g].id)));
  $("hub-view").onclick = async () => {
    await setView(app.d3 ? "2d" : "3d");
    hub();
  };
  $("hub-sound").onclick = () => {
    sound.setMuted(!sound.isMuted());
    hub();
  };
}
function open(id, again = false) {
  app.game = games.find((g) => g.id === id) ?? games[0];
  if (!again) app.beaten = false;
  const seed = app.seed && !again ? app.seed : (Math.random() * 2 ** 31) | 0 || 1;
  app.S = create(app.game, seed);
  app.screen = "play";
  app.paused = false;
  app.overT = 0;
  app.newBest = false;
  shown = { score: -1, lives: -1, combo: -1, over: null };
  fx.clear();
  setTheme();
  document.body.dataset.screen = "play";
  document.body.dataset.mode = app.game.mode;
  $("hud").hidden = false;
  $("btn-back").hidden = app.solo;
  $("btn-theme").hidden = !app.game.theme.light;
  $("coach").textContent = app.game.text.how;
  $("coach").hidden = false;
  show("");
  sub();
  hud();
  setView(app.d3 ? "3d" : "2d", true);
  draw();
}
function over() {
  const S = app.S;
  S.carded = true;
  app.screen = "over";
  const current = () => app.S === S && app.screen === "over"; // Play again or All games may come before the scores do
  finish(app.game.id, S.score).then(async (isBest) => {
    app.newBest = isBest;
    app.bests = await loadBests();
    sub();
    const top = await topScores();
    if (current()) card(over.html(top));
  });
  card(over.html([]));
}
over.html = (top) => {
  const S = app.S, g = app.game;
  const won = app.beat && S.score > app.beat;
  return `<div class="card over"><div class="kick">${won ? "Challenge beaten" : app.newBest ? "New best" : "Game over"}</div><div class="big">${S.score}</div><div class="small">Best ${best()} · longest streak ${S.maxCombo}${app.beat ? ` · to beat ${app.beat}` : ""}</div>
    ${top.length ? `<ol class="top">${top.slice(0, 5).map((t) => `<li class="${t.me ? "me" : ""}"><span>${esc(t.name)}</span><b>${esc(t.value)}</b></li>`).join("")}</ol>` : ""}
    <div class="row"><button class="primary" id="again">Play again</button><button id="challenge">Challenge a friend</button>${app.solo ? "" : '<button id="home">All games</button>'}</div>
    <p class="note">${esc(g.name)} · ${g.input.kind === "tap" ? "tap" : g.input.kind === "hold" ? "hold" : "tap a lane"}</p></div>`;
};
function card(html) {
  show(html, "overlay");
  $("again")?.addEventListener("click", () => open(app.game.id, true));
  $("home")?.addEventListener("click", hub);
  $("challenge")?.addEventListener("click", challenge);
}
async function challenge() {
  const u = new URL(location.href.split("#")[0]);
  u.search = new URLSearchParams({ game: app.game.id, seed: app.S.seed0, beat: app.S.score }).toString();
  const text = `Beat my ${app.S.score} in ${app.game.name}`, invited = inUtopia() ? await invite() : "";
  const link = invited || u.href;
  try {
    if (navigator.share) return void (await navigator.share({ title: app.game.name, text, url: link }));
    await navigator.clipboard.writeText(`${text} ${link}`);
    toast("Challenge link copied");
  } catch {
    toast(link);
  }
}
function help() {
  const g = app.game;
  app.paused = true;
  app.screen = "help";
  const how = g.input.kind === "lanes" ? "Tap a lane, or use the arrow keys" : g.input.kind === "hold" ? "Press and hold; let go to release (Space or mouse)" : "Tap, click or press Space";
  show(
    `<div class="card"><h2>${esc(g.name)}</h2><p class="small">${esc(g.tagline ?? "")}</p><ul>${g.text.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul><p class="small">${how}. M mutes, V changes the view, Esc pauses.</p>
    <p class="small">AR: ${sup.ar ? "tap Play in AR, point at a table, tap to place it." : sup.vr ? "VR is available on this device." : "live AR needs Android Chrome or a headset."}${ios() ? " On iPhone and iPad, View in your room shows it on your table." : ""}</p><div class="row"><button class="primary" id="go">${app.S?.started ? "Resume" : "Play"}</button></div></div>`,
    "overlay",
  );
  $("go").onclick = resume;
}
function pause() {
  if (app.screen !== "play" || !app.S.started || app.S.over) return;
  app.paused = true;
  release(app.S); // the finger or key may be let go while paused
  app.screen = "pause";
  show(`<div class="card"><h2>Paused</h2><div class="row"><button class="primary" id="go">Resume</button><button id="rules">How to play</button>${app.solo ? "" : '<button id="home">All games</button>'}</div></div>`, "overlay");
  $("go").onclick = resume;
  $("rules").onclick = help;
  $("home")?.addEventListener("click", hub);
}
function resume() {
  app.paused = false;
  app.screen = "play"; // a run that ended meanwhile gets its card from the loop, once
  show("");
  if (app.S.carded) (app.screen = "over"), card(over.html([])); // it had it already: show it again
}

// ---------- input
const nearestLane = (x) => {
  let b = 0, bd = 1e9;
  for (let i = 0; i < laneCount(app.S); i++) if (Math.abs(laneX(app.S, i) - x) < bd) ((bd = Math.abs(laneX(app.S, i) - x)), (b = i));
  return b;
};
function down(lane = 0) {
  const S = app.S;
  if (!S || app.screen !== "play" || app.paused) return;
  sound.unlock();
  if (!S.started) $("coach").hidden = true;
  press(S, lane);
}
function up() {
  if (app.S && app.screen === "play") release(app.S);
}
const pointers = new Set();
stage.addEventListener("pointerdown", (e) => {
  if (e.target.closest("button")) return;
  e.preventDefault();
  stage.setPointerCapture?.(e.pointerId);
  pointers.add(e.pointerId);
  const S = app.S;
  if (!S) return;
  let lane = 0;
  if (app.game.input.kind === "lanes") {
    const r = stage.getBoundingClientRect(), x = v3 && !c3.hidden ? v3.pickX(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)) : v2.pickX(e.clientX - r.left);
    lane = nearestLane(x);
  }
  down(lane);
});
const lift = (e) => {
  pointers.delete(e.pointerId);
  if (!pointers.size) up();
};
stage.addEventListener("pointerup", lift);
stage.addEventListener("pointercancel", lift);
const KEYS = { beat: ["d", "f", "j", "k", "l"], lanes: [] };
addEventListener("keydown", (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase(), S = app.S;
  if (k === "m") return void (sound.setMuted(!sound.isMuted()), toast(sound.isMuted() ? "Sound off" : "Sound on"));
  if (k === "v" && app.game) return void setView(app.d3 ? "2d" : "3d");
  if (k === "escape") return app.screen === "play" ? pause() : app.screen === "pause" || app.screen === "help" ? resume() : void 0;
  if (k === "h" && app.game && app.screen === "play") return help();
  if (!S || app.screen !== "play") {
    if ((k === " " || k === "enter") && app.screen === "over") (e.preventDefault(), open(app.game.id, true));
    return;
  }
  const kind = app.game.input.kind;
  if (kind === "lanes") {
    const n = laneCount(S);
    let lane = -1;
    if (/^[1-9]$/.test(k)) lane = +k - 1;
    else if (app.game.mode === "lanes" && (k === "arrowleft" || k === "a")) lane = (S.m.lane ?? 0) - 1;
    else if (app.game.mode === "lanes" && (k === "arrowright" || k === "d")) lane = (S.m.lane ?? 0) + 1;
    else if (app.game.mode === "beat" && KEYS.beat.includes(k)) lane = KEYS.beat.indexOf(k);
    else if (app.game.mode === "beat" && ["arrowleft", "arrowdown", "arrowup", "arrowright"].includes(k)) lane = ["arrowleft", "arrowdown", "arrowup", "arrowright"].indexOf(k);
    else if (k === " " || k === "enter") lane = Math.floor(n / 2);
    if (lane >= 0 && lane < n) (e.preventDefault(), down(lane));
  } else if ([" ", "enter", "arrowup", "w"].includes(k)) (e.preventDefault(), down());
});
addEventListener("keyup", (e) => {
  if ([" ", "enter", "arrowup", "w"].includes(e.key.toLowerCase()) && app.game?.input.kind === "hold") up();
});
document.addEventListener("visibilitychange", () => document.hidden && pause());
addEventListener("blur", () => up());
$("btn-view").onclick = () => setView(app.d3 ? "2d" : "3d");
$("btn-sound").onclick = () => {
  sound.setMuted(!sound.isMuted());
  $("btn-sound").classList.toggle("off", sound.isMuted());
};
$("btn-theme").onclick = () => {
  app.dark = !app.dark;
  store.set("tap.theme", app.dark ? "dark" : "light");
  setTheme();
  draw();
};
$("btn-help").onclick = () => app.game && (app.screen === "help" ? resume() : help());
$("btn-pause").onclick = () => (app.screen === "pause" ? resume() : pause());
$("btn-back").onclick = hub;
$("btn-ar").onclick = async () => (await ensureXR())?.start("ar");
$("btn-vr").onclick = async () => (await ensureXR())?.start("vr");
const ios = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
$("btn-ql").onclick = async () => {
  if (!(await ensure3d())) return;
  setView("3d", true);
  draw();
  const url = await quickLook(v3, view(app.S).cam), a = document.createElement("a");
  a.rel = "ar";
  a.href = url;
  a.download = `${app.game.id}.usdz`;
  a.append(document.createElement("img"));
  document.body.append(a);
  a.click();
  a.remove();
  setView(app.d3 ? "3d" : "2d", true);
};

// ---------- the loop
function events() {
  const S = app.S;
  for (const e of S.ev) {
    sound.play(e, app.game.sound);
    const c = e.c ?? 0;
    if (e.k === "hit") fx.burst(e.x ?? 0, e.y ?? 0, e.z ?? 0, c, 8);
    else if (e.k === "perfect") {
      fx.burst(e.x ?? 0, e.y ?? 0, e.z ?? 0, c, 18, 4.4);
      flash("Perfect");
    } else if (e.k === "miss") {
      fx.burst(e.x ?? 0, e.y ?? 0, e.z ?? 0, -3, 12, 3);
      fx.shake = 0.5;
      navigator.vibrate?.(40);
    } else if (e.k === "over") {
      fx.burst(e.x ?? 0, e.y ?? 0, e.z ?? 0, -3, 26, 5);
      fx.shake = 0.8;
      navigator.vibrate?.([60, 40, 90]);
    }
  }
  S.ev.length = 0;
}
function flash(t) {
  const f = $("flash");
  f.textContent = t;
  f.classList.remove("on");
  void f.offsetWidth;
  f.classList.add("on");
}
function advance(dt) {
  const S = app.S;
  if (S && !app.paused && app.screen !== "hub") {
    if (app.screen === "play" || app.screen === "over") step(S, dt);
    events();
    if (S.over && app.screen === "play" && (app.overT += dt) > 0.9) over();
  }
  fx.tick(dt);
}
function draw() {
  const S = app.S;
  if (!S) return;
  hud();
  const frame = view(S);
  frame.items.push(...fx.items());
  if (v3 && !c3.hidden) v3.draw(frame, frame.items, app.th, fx.shake);
  else if (!c2.hidden) v2.draw(frame, app.th, fx.shake);
}
let last = 0, raf = 0;
function tick(now, xrFrame) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  if (!app.manual) advance(dt);
  if (xr) xr.frame(xrFrame);
  draw();
  if (!xrFrame && !(v3 && v3.renderer.xr.isPresenting)) raf = requestAnimationFrame(tick);
}
const loop = () => {
  cancelAnimationFrame(raf);
  if (v3 && v3.renderer.xr.isPresenting) v3.renderer.setAnimationLoop(tick);
  else {
    v3?.renderer.setAnimationLoop(null);
    raf = requestAnimationFrame(tick);
  }
};
const xrChanged = new MutationObserver(loop);
xrChanged.observe(document.body, { attributes: true, attributeFilter: ["class"] });

// ---------- boot
sound.isMuted() && $("btn-sound").classList.add("off");
$("btn-view").textContent = app.d3 ? "2D" : "3D";
Promise.all([loadBests().then((b) => (app.bests = b)), xrSupport().then((s) => (sup = s))]).then(() => {
  const id = q.get("game");
  if (id && games.some((g) => g.id === id)) open(id);
  else hub();
  const bar = $("buttons");
  $("btn-ar").hidden = !sup.ar;
  $("btn-vr").hidden = !sup.vr;
  $("btn-vr").textContent = sup.phone ? "Cardboard VR" : "Enter VR";
  $("btn-ql").hidden = !(ios() && !sup.ar);
  bar.hidden = $("btn-ar").hidden && $("btn-vr").hidden && $("btn-ql").hidden;
  if (app.d3) setView("3d", true);
  loop();
});

// ---------- hooks for the checks
window.__tap = {
  app, fx,
  get S() { return app.S; },
  get v3() { return v3; },
  get xr() { return xr; },
  press: down, release: up,
  /** Move the game on by `sec` seconds of its own time, drawing once at the end (the checks use this with ?clock=manual). */
  advance(sec, drawIt = true) {
    for (let t = 0; t < sec; t += 1 / 60) advance(Math.min(1 / 60, sec - t));
    if (drawIt) draw();
    return app.S ? { score: app.S.score, over: app.S.over, started: app.S.started, lives: app.S.lives, screen: app.screen } : null;
  },
};
