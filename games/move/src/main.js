// Move: controller. One run (chart.js) drawn as 2D lanes, a 3D stage, VR (fists) and AR (the stage placed in your room); saves and scores through the bridge.
// eslint-disable-next-line import/no-unresolved -- a virtual module made by shared/build.mjs: every games/*.move.json
import games from "engine:games";
import { parseMoveRoutine } from "../schema.ts";
import { isMuted, setMuted, tone } from "../../shared/audio.js";
import { bridge } from "../../shared/bridge.js";
import { $, gameCards, h, makeSheet, num, params, pasteBox, toast } from "../../shared/ui.js";
import { setupXR } from "../../shared/xr.js";
import { LEVELS, newRun } from "./chart.js";
import { createScene } from "./scene.js";
import { createView2D } from "./view2d.js";

const sheet = makeSheet(), br = bridge("move");
let R, run, level = "normal", view = "2d", scene, v2, xr, arOn = false, playing = false, t0 = 0, pausedAt = null, profile = { best: {}, level: "normal" }, nextBeat = 0, last = 0, flashT;

const lum = (hex) => { const v = parseInt(hex.slice(1), 16); return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255; };
const hz = (name) => { const [, n, s, o] = /^([A-G])(#?)(\d)$/.exec(name), midi = 12 * (+o + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[n] + (s ? 1 : 0); return 440 * 2 ** ((midi - 69) / 12); };
const now = () => pausedAt ?? performance.now();
const clock = () => (now() - t0) / 1000;

function load(r) {
  R = r;
  const root = document.documentElement.style;
  root.setProperty("--accent", r.colors.left);
  root.setProperty("--on-accent", lum(r.colors.left) > 0.6 ? "#0b1020" : "#ffffff");
  root.setProperty("--fog", r.colors.fog);
  $("#name").textContent = r.name;
  $("#tagline").textContent = r.tagline || "";
  document.title = `${r.name} · Move`;
  v2 = createView2D($("#c2d"), r);
  if (scene) { scene.renderer.setAnimationLoop(null); scene.dispose(); scene.host.replaceChildren(); scene = xr = null; requestAnimationFrame(frame); }
  reset();
  setView(view);
}
function reset(l = level) {
  level = l;
  run = newRun(R, level);
  run.ar = arOn;
  playing = false;
  pausedAt = performance.now();
  t0 = pausedAt;
  nextBeat = 0;
  scene?.setRun(run);
  hud();
}
function start(l = level, skip = 0) {
  reset(l);
  sheet.hide();
  playing = true;
  pausedAt = null;
  t0 = performance.now() - skip * 1000;
}

// ---- views, VR and AR
function setView(v) {
  view = v;
  document.querySelectorAll("#views button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  $("#c2d").hidden = v !== "2d";
  $("#c3d").hidden = v !== "3d";
  if (v === "3d" && !scene) {
    scene = createScene($("#c3d"), R, run);
    xr = setupXR({
      renderer: scene.renderer, scene: scene.scene, camera: scene.camera, world: scene.world, size: 1, metres: 1, vr: true, gaze: false, slot: $("#xr"), arLabel: "Workout in your room", onError: toast,
      onTap: (o, d, mode) => { if (mode === "ar" && playing) { const n = scene.pick(o, d, 0.45); n && strikeNote(n); } },
      buttons: [["Duck", "duck", () => ((run.ducking = true), setTimeout(() => (run.ducking = false), 900))]],
      onSession: (mode, on) => {
        arOn = on && mode === "ar";
        run.ar = arOn;
        scene.ar(arOn);
        if (on) { scene.world.position.set(0, 0, mode === "vr" ? -0.6 : 0); if (mode === "ar") reset(); else start(); sheet.hide(); }
        else scene.world.position.set(0, 0, 0), scene.world.scale.setScalar(1), scene.world.quaternion.identity();
      },
      onPlaced: () => start(),
    });
    scene.renderer.setAnimationLoop(frame);
  }
}
$("#b-sound").onclick = () => (setMuted(!isMuted()), ($("#b-sound").style.opacity = isMuted() ? 0.4 : 1));
document.querySelectorAll("#views button").forEach((b) => (b.onclick = () => setView(b.dataset.v)));
$("#b-menu").onclick = () => menu();

// ---- input
function strikeNote(n) { if (run.judge(n, clock())) hit(n.lane); }
function strikeLane(id) { if (playing && run.strike(id, clock())) hit(id); }
function hit(id) { v2.hit(id); scene?.ringFlash(id); scene?.burst(id); }
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea") || !sheet.el.hidden || e.repeat) return;
  if (e.key === " ") return void ((run.ducking = true), $("#duck").classList.add("on"), e.preventDefault());
  const l = R.lanes.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
  if (l) strikeLane(l.id);
});
addEventListener("keyup", (e) => e.key === " " && ((run.ducking = false), $("#duck").classList.remove("on")));
{
  const d = $("#duck"), set = (on) => (run && (run.ducking = on), d.classList.toggle("on", on));
  d.onpointerdown = () => set(true);
  d.onpointerup = d.onpointerleave = d.onpointercancel = () => set(false);
  $("#c2d").addEventListener("pointerdown", (e) => playing && strikeLane(v2.laneAt(e)));
  $("#c3d").addEventListener("pointerdown", (e) => {
    if (!playing || renderer()?.xr.isPresenting) return;
    const x = scene.fromScreen(e);
    x?.note ? strikeNote(x.note) : x?.lane && strikeLane(x.lane);
  });
}
const renderer = () => scene?.renderer;

// ---- the loop
function frame(ts, xrFrame) {
  const dt = Math.min(50, ts - (last || ts));
  last = ts;
  if (playing) {
    const t = clock();
    run.tick(t);
    music(t);
    for (const e of run.drain()) {
      if (e.type === "perfect" || e.type === "good") { tone(e.type === "perfect" ? 880 : 660, { len: 0.07, type: "triangle", vol: 0.05 }); hit(e.lane); }
      if (e.type === "duck") tone(330, { to: 220, len: 0.1 });
      if (e.type === "done") finish();
    }
    if (run.flash) (flash(run.flash.text), (run.flash = null));
    hud();
  }
  if (view === "2d") v2.draw(run, dt);
  else if (scene) { scene.update(run, dt); xr?.update(xrFrame); scene.render(); }
  if (!scene) requestAnimationFrame(frame);
}
function flash(text) {
  const f = $("#flash");
  f.textContent = text;
  f.classList.remove("on");
  void f.offsetWidth;
  f.classList.add("on");
  clearTimeout(flashT);
  flashT = setTimeout(() => f.classList.remove("on"), 450);
}
function music(t) { // a kick, a hat and a bass note on each beat, scheduled just ahead of the clock
  if (isMuted()) return;
  const m = R.music;
  for (; nextBeat * run.beat <= t + 0.25; nextBeat++) {
    if (nextBeat < 0) continue;
    const at = Math.max(0, nextBeat * run.beat - t), i = nextBeat % 4;
    m.kick[i] && tone(60, { to: 40, len: 0.14, vol: 0.14, at });
    m.hat[i] && tone(7000, { len: 0.03, type: "square", vol: 0.012, at });
    tone(hz(m.bass[nextBeat % m.bass.length]), { len: run.beat * 0.8, type: "sawtooth", vol: 0.02, at });
  }
}
function hud() {
  const set = (k, v) => ($(`[data-k=${k}]`).textContent = v);
  set("score", num(run.score));
  set("combo", `x${run.mult()}`);
  set("streak", run.combo);
  set("acc", `${Math.round(run.accuracy() * 100)}%`);
  set("section", playing || run.t ? run.section() : "Get ready");
  $("#prog").style.width = `${Math.min(100, (Math.max(0, run.t) / run.end) * 100)}%`;
}

// ---- menu, results, saves
const key = () => `${R.id}:${level}`;
function finish() {
  playing = false;
  const best = profile.best[key()] ?? 0, fresh = run.score > best;
  if (fresh) profile.best[key()] = run.score;
  profile.level = level;
  br.save(profile);
  br.score(run.score);
  tone(660, { to: 1320, len: 0.4 });
  sheet.show(
    h("h1", {}, "Session complete"), h("p", { class: "sub" }, `${R.name} · ${level}${fresh ? " · new best!" : ""}`),
    h("div", { class: "results" }, ...[[num(run.score), "Score"], [`${Math.round(run.accuracy() * 100)}%`, "Accuracy"], [run.best, "Best streak"], [`~${run.kcal()}`, "kcal (estimate)"]].map(([b, s]) => h("div", {}, h("b", {}, b), h("span", {}, s)))),
    h("p", { class: "muted" }, R.effort.note),
    h("div", { class: "row", style: "justify-content:center" }, h("button", { class: "btn primary", "data-a": "again", onclick: () => (sheet.hide(), start()) }, "Again"), h("button", { class: "btn", "data-a": "menu", onclick: () => menu() }, "Menu")),
  );
}
function menu() {
  if (playing) { pausedAt = performance.now(); playing = false; resume = true; }
  const go = () => { sheet.hide(); if (resume) { resume = false; t0 += performance.now() - pausedAt; pausedAt = null; playing = true; } else start(); };
  sheet.show(
    h("h1", {}, R.name), h("p", { class: "sub" }, R.tagline || ""),
    h("ul", {}, R.text.rules.map((r) => h("li", {}, r))),
    h("div", { class: "seg lv", role: "tablist", "aria-label": "Difficulty" }, LEVELS.map((l) => h("button", { class: l === level ? "on" : "", "data-l": l, onclick: (e) => { level = l; e.target.parentNode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target)); resume = false; reset(l); } }, l[0].toUpperCase() + l.slice(1)))),
    profile.best[key()] ? h("p", { class: "muted" }, `Best at ${level}: ${num(profile.best[key()])}`) : null,
    h("div", { class: "row", style: "justify-content:center" }, h("button", { class: "btn primary", "data-a": "play", onclick: go }, resume ? "Resume" : "Start")),
    h("h3", { class: "muted", style: "margin-top:14px" }, "Routines"),
    gameCards(games, R.id, (g) => (resume = false, load(g), menu())),
    pasteBox(parseMoveRoutine, (g) => (resume = false, load(g), menu())),
  );
}
let resume = false;

// ---- start
(async () => {
  profile = { ...profile, ...(await br.load()) };
  const r = games.find((x) => x.id === params.get("game")) || games[0];
  level = LEVELS.includes(params.get("level")) ? params.get("level") : profile.level;
  view = params.get("view") === "3d" ? "3d" : "2d";
  load(r);
  requestAnimationFrame(frame);
  params.get("play") ? start(level, +params.get("skip") || 0) : menu();
  if (params.get("play")) sheet.hide();
  const skipTo = (t) => (t0 = now() - t * 1000), hold = (on) => (on ? (pausedAt ??= performance.now()) : pausedAt !== null && ((t0 += performance.now() - pausedAt), (pausedAt = null))); // for the checks: freeze the clock, jump in time
  window.__eng = { run: () => run, routine: () => R, scene: () => scene, xr: () => xr, view: () => view, setView, start, menu, load, clock, skipTo, hold, strikeLane, playing: () => playing, level: () => level, profile: () => profile, games: () => games, arOn: () => arOn };
})();
