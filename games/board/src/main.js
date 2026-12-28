// Board engine app controller: menus, turn flow, solo / pass-and-play / online rooms, HUD.
import { chooseMove, LEVEL_RATING } from "./ai.js";
import { aiMove, DEFAULT_COLORS, svgBoard } from "./classic.js";
import { setupAR } from "./ar.js";
import { createBoard3D } from "./scene3d.js";
import { isMuted, setMuted, sfx, unlockAudio } from "./audio.js";
import * as Bridge from "./bridge.js";
// eslint-disable-next-line import/no-unresolved -- a virtual module made by build.mjs: every games/*.board.json
import games from "board:games";
import { parseBoardGame } from "../schema.ts";
import { applyMove, isLegal, isOver, legalMoves, light, moveAt, newGame, playerCounts, rate, replay, seatToMove, totalTurns, winners } from "./rules.js";
import { handLayout, spots } from "./hands.js";
import { addMove, join, leave, newRoom, rulesOf, seatOf, start, stateOf } from "./room.js";
import { createScene, SEAT_COLORS, SEAT_NAMES } from "./scene.js";
import { setupXR } from "./xr.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CROWN = [
  '<svg viewBox="0 0 24 24"><path d="M12 2l8.5 10L12 22 3.500 12z"/></svg>',
  '<svg viewBox="0 0 24 24"><rect x="4.500" y="4.500" width="15" height="15" rx="2"/></svg>',
  '<svg viewBox="0 0 24 24"><path d="M12 3l9 17H3z"/></svg>',
  '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 100 18 9 9 0 000-18zm0 5a4 4 0 110 8 4 4 0 010-8z" fill-rule="evenodd"/></svg>',
];
const AI_NAMES = ["Moss", "Fern", "Reed", "Sage"];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const badge = (seat) => `<span class="badge" style="background:${SEAT_COLORS[seat]};--c:${SEAT_COLORS[seat]}">${CROWN[seat]}</span>`;

const scene = createScene($("c"));
const THEME_KEY = "bi.theme";
const prefersLight = () => matchMedia("(prefers-color-scheme: light)").matches;
const me = Bridge.identity();
const app = {
  mode: null, // solo | pass | online
  seats: [], // [{name, ai: level|null, id}]
  state: null,
  sel: -1,
  profile: { games: 0, wins: 0, rating: 1000, coached: false, best: 0 },
  saved: null,
  room: null,
  doc: null,
  pending: null, // {index, cell} our unacknowledged online move
  level: "normal",
  aiToken: -1,
  coach: 0,
  lastHumanTurn: -1,
  over: false,
  viewIdx: 0,
  pre: [], // classic: the cells picked so far for the move being made
  view: new URLSearchParams(location.search).get("view") || (innerWidth < 700 ? "2d" : "3d"), // 2D is the default on phones
  cl: false, // the game in play is a classic game (a rule module)
  b3: null,
  game: null, // the game file in play
  rs: null, // ...compiled
  picked: games[0], // the game chosen in the menu
  theme: (() => {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch {
      return null;
    }
  })(),
};
app.toastHint = (m) => toast(m, 6000);
window.__bi = { app, scene, games, suggest: () => chooseMove(app.state, "hard"), me, legal: () => (app.state ? legalMoves(app.state) : []), xy3: (c) => app.b3?.screenOf(c) }; // test hook (no data leaves the page)

// ---------------------------------------------------------------- helpers
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}
const screen = (html, bind) => {
  const s = $("screen");
  s.hidden = !html;
  s.innerHTML = html || "";
  if (html && bind) bind(s);
  if (html) s.querySelector("input")?.focus({ preventScroll: true });
};
const closeScreen = () => screen("");
const mySeat = () => {
  if (app.mode === "solo") return 0;
  if (app.mode === "online") return seatOf(app.doc, me.id);
  return seatToMove(app.state);
};
const canAct = () => !!app.state && !app.over && !app.busy && app.seats[seatToMove(app.state)] && !app.seats[seatToMove(app.state)].ai && (hot() || seatToMove(app.state) === mySeat());
/** One screen, anyone may play the seat to move: pass and play, and phones as hands (the laptop can still tap the board). */
const hot = () => app.mode === "pass" || app.mode === "live";
const seatName = (i) => app.seats[i]?.name || app.game?.players.names?.[i] || SEAT_NAMES[i];
const pnames = (g) => g.players.names || SEAT_NAMES;
const themeMode = () => app.theme || (prefersLight() ? "light" : "dark");

/** Make a game file the one in play: compile it, build its island, set its look. */
function loadGame(game) {
  app.game = game;
  app.rs = rulesOf(game);
  document.title = game.name;
  app.cl = !!app.rs.classic;
  app.pre = [];
  document.body.classList.toggle("classic", app.cl);
  if (app.cl) setViewMode(app.view);
  else scene.setGame(app.rs, game.players.colors);
  applyMode();
}
function applyMode() {
  const m = themeMode();
  document.documentElement.dataset.theme = m;
  document.querySelector("meta[name=color-scheme]").setAttribute("content", m);
  scene.setTheme(m, app.game?.theme);
  app.b3?.setTheme(m, app.game?.theme);
}
const colorsOf = () => app.game?.players.colors || DEFAULT_COLORS;

// ---------------------------------------------------------------- classic games: views, taps, HUD
function ensure3d() {
  if (!app.b3) {
    app.b3 = createBoard3D($("c3"));
    app.ar = setupAR(app.b3, { tap: (c) => tapClassic(c), say: (t) => toast(t, 5000), sfx: sfx.select, onSession: (on) => document.body.classList.toggle("in-xr", on) });
    bindBoard3d();
  }
  const mod = app.rs.mod;
  app.b3.setGame(mod, app.game, app.state ? app.state.core : mod.init(), colorsOf());
  app.b3.setTheme(themeMode(), app.game.theme);
  app.b3.resize();
  app.b3.setView(mod.view(app.state ? app.state.core : mod.init()), { instant: true });
}
function setViewMode(v) {
  app.view = v;
  document.body.classList.toggle("v2d", v === "2d");
  document.body.classList.toggle("v3d", v === "3d");
  $("board2d").hidden = v !== "2d";
  $("c3").hidden = v !== "3d";
  if (v === "3d") ensure3d();
  if (app.state) presentClassic({ instant: true });
  else previewClassic();
}
/** The starting position behind the menu. */
function previewClassic() {
  const core = app.rs.mod.init();
  const view = app.rs.mod.view(core);
  $("board2d").innerHTML = svgBoard(app.rs.mod, view, app.game, { sel: -1, targets: [], origins: [], colors: colorsOf() });
  app.b3?.setView(view, { instant: true });
}
const eqm = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const pref = (m, p) => p.every((v, i) => m[i] === v);
const firsts = (moves, pre) => [...new Set(moves.filter((m) => pref(m, pre) && m.length > pre.length).map((m) => m[pre.length]))];
function presentClassic({ instant = false } = {}) {
  const st = app.state;
  if (!st) return;
  const mod = app.rs.mod;
  const view = mod.view(st.core);
  const moves = canAct() ? legalMoves(st) : [];
  const pre = app.pre;
  const next = firsts(moves, pre).filter((c) => c >= 0);
  const targets = pre.length || (moves.length <= 24 && moves.every((m) => m.length === 1)) ? next : [];
  const origins = !pre.length && moves.some((m) => m.length > 1) ? next : [];
  const sel = pre.length ? pre[pre.length - 1] : -1;
  $("board2d").innerHTML = svgBoard(mod, view, app.game, { sel, targets, origins, colors: colorsOf() });
  if (app.b3) {
    app.b3.setView(view, { instant });
    app.b3.setMarks({ sel, targets, origins });
  }
  renderHud();
}
/** Where a tap counts: a game may say (Four in a Row takes the whole column). */
const moveCell = (cell) => app.rs.mod.tap?.(cell) ?? cell;
function tapClassic(cell) {
  const st = app.state;
  if (!st || app.over) return;
  if (!canAct()) {
    const s = seatToMove(st);
    toast(app.seats[s]?.ai ? `${seatName(s)} is thinking…` : `Waiting for ${seatName(s)}`);
    return sfx.nope();
  }
  const moves = legalMoves(st);
  let pre = app.pre;
  cell = moveCell(cell);
  if (pre.length && pre[pre.length - 1] === cell) pre = pre.slice(0, -1); // tapping the picked piece again puts it down
  else if (moves.some((m) => pref(m, [...pre, cell]))) pre = [...pre, cell];
  else if (firsts(moves, []).includes(cell)) pre = [cell];
  else {
    if (pre.length) pre = [];
    else (toast("Nothing to move there"), sfx.nope());
  }
  app.pre = pre;
  const hit = pre.length ? moves.filter((m) => pref(m, pre)) : [];
  const done = hit.find((m) => eqm(m, pre));
  if (done && hit.length === 1) {
    app.pre = [];
    return commit(done, app.mode === "online" ? me.id : null);
  }
  if (pre.length) sfx.select();
  const choice = hit.length > 1 && hit.every((m) => m.length === pre.length + 1) && app.rs.mod.pick?.(st.core, pre);
  if (choice) { // promotion: the next element is a choice, not a cell
    present();
    return chooseAmong(choice, (i) => (app.pre = [], commit([...pre, i], app.mode === "online" ? me.id : null)));
  }
  present();
}
function chooseAmong(labels, pick) {
  const c = $("coach");
  c.hidden = false;
  c.className = "glass choose";
  c.innerHTML = labels.map((l, i) => `<button data-i="${i}">${esc(l)}</button>`).join("");
  c.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    c.onclick = null;
    c.hidden = true;
    pick(Number(b.dataset.i));
  };
}
const countsOf = (view, seat) => view.cells.reduce((n, c) => n + ((c.p && c.p.s === seat) || ((c.k === "store" || c.k === "pit") && false) ? 1 : 0), 0);
/** What each side's chip shows: discs or men on the board, boxes taken, seeds in the store; chess and the line games show none. */
function scoreOf(view, seat) {
  const k = app.game.rules.module;
  if (k === "boxes") return view.cells.filter((c) => c.k === "box" && c.o === seat).length;
  if (k === "mancala") return view.cells.find((c) => c.k === "store" && c.o === seat)?.n ?? 0;
  if (["reversi", "draughts", "go", "morris"].includes(k)) return countsOf(view, seat);
  return "";
}
function renderHudClassic() {
  const st = app.state;
  const mod = app.rs.mod;
  const view = mod.view(st.core);
  const turnSeat = seatToMove(st);
  const col = colorsOf();
  $("players").innerHTML = [0, 1].map((i) => {
    const p = app.seats[i];
    const on = i === turnSeat;
    return `<div class="chip glass${on ? " on" : ""}" role="listitem" style="--c:${col[i]}" aria-label="${esc(p.name)}${on ? ", to move" : ""}"><span class="badge" style="background:${col[i]}"></span><span><div class="nm">${esc(p.name)}</div><div class="sub">${p.ai ? "AI · " + (p.ai === "normal" ? "medium" : esc(p.ai)) : on ? "to move" : "&nbsp;"}</div></span><span class="sc">${scoreOf(view, i)}</span></div>`;
  }).join("");
  const status = $("status");
  status.hidden = app.over;
  if (!app.over) {
    const mine = canAct();
    let text;
    if (app.mode === "online" && mySeat() < 0) text = `Watching · ${seatName(turnSeat)} to move`;
    else if (mine) text = app.mode === "pass" ? `${seatName(turnSeat)}'s turn` : "Your turn";
    else if (app.seats[turnSeat]?.ai) text = `${seatName(turnSeat)} is thinking`;
    else text = `Waiting for ${seatName(turnSeat)}`;
    if (view.check >= 0) text += " · check";
    status.style.setProperty("--c", col[turnSeat]);
    status.className = "glass";
    status.innerHTML = `<i></i><span>${esc(text)}</span><span style="color:var(--dim);font-weight:500">Move ${st.moves.length + 1}</span>`;
    app.ar?.turn(text);
  }
  const mine = canAct();
  $("btn-confirm").disabled = true;
  $("btn-cancel").disabled = !(mine && app.pre.length);
  $("btn-pass").hidden = !(mine && legalMoves(st).some((m) => m[0] === -1));
  const coach = $("coach");
  if (!coach.classList.contains("choose") || coach.hidden) {
    const show = !app.profile.coached && mine && !!app.game.text.coach?.length && st.moves.length < 4;
    coach.hidden = !show;
    if (show) {
      coach.className = "glass";
      coach.textContent = app.game.text.coach[Math.min(app.pre.length, app.game.text.coach.length - 1)];
    }
  }
  $("btn-sound").classList.toggle("off", isMuted());
}


async function persist() {
  if (app.unread) return; // the save couldn't be read: writing would put an empty one over it
  // only a solo game on screen writes the unfinished one (and ends it when over): menus, pass and play and rooms keep it
  const solo = app.mode === "solo" && app.state ? (app.over ? null : { game: app.game, n: app.state.n, seed: app.state.seed, level: app.level, seats: app.seats, moves: app.state.moves }) : app.saved?.solo ?? null;
  app.saved = { v: 1, me: me.id, profile: app.profile, solo, lastRoom: app.room ? app.room.id : app.saved?.lastRoom || null };
  await Bridge.save(app.saved);
}

// ---------------------------------------------------------------- scene sync
const viewOf = (state, ghost = -1, ghostSeat = 0) => {
  const L = light(state);
  return { h: state.h, o: state.o, ctrl: L.ctrl, lit: L.lit, rays: L.rays, ghost, ghostSeat, score: L.score };
};

function present({ instant = false } = {}) {
  if (!app.state) return;
  if (app.cl) return presentClassic({ instant });
  if (app.sel >= 0 && canAct()) {
    const seat = seatToMove(app.state);
    scene.setView(viewOf(applyMove(app.state, app.sel), app.sel, seat), { instant });
    scene.setSelected(app.sel, seat);
  } else {
    scene.setView(viewOf(app.state), { instant });
    scene.setSelected(-1);
  }
  renderHud();
  syncHands();
}

function select(cell) {
  if (app.cl) return tapClassic(cell);
  if (!canAct()) {
    if (app.state && !app.over && cell >= 0) {
      const s = seatToMove(app.state);
      toast(app.seats[s]?.ai ? `${seatName(s)} is thinking…` : `Waiting for ${seatName(s)}`);
      sfx.nope();
    }
    return;
  }
  const seat = seatToMove(app.state);
  if (cell < 0) return cancel();
  if (!isLegal(app.state, cell, seat)) {
    toast(app.state.h[cell] && app.state.o[cell] !== seat ? "That beacon belongs to someone else" : "That beacon is already at full height");
    sfx.nope();
    return;
  }
  if (app.sel === cell) return confirm();
  app.sel = cell;
  sfx.select();
  if (app.coach === 0) app.coach = 1;
  present();
}
function cancel() {
  if (app.cl) return (app.pre = []), ($("coach").classList.remove("choose"), present());
  if (app.sel < 0) return;
  app.sel = -1;
  present();
}

async function confirm() {
  if (app.sel < 0 || !canAct()) return;
  const cell = app.sel;
  app.sel = -1;
  await commit(cell, app.mode === "online" ? me.id : null);
}

/** Apply a move for the seat to move (human or AI) in the current mode. */
async function commit(cell, by) {
  if (app.mode === "online") {
    const index = app.doc.moves.length;
    const asAI = by === "ai";
    const next = addMove(app.doc, cell, asAI ? "ai" : me.id, Date.now());
    if (!next) {
      toast("That move is no longer possible");
      return;
    }
    if (!asAI) app.pending = { index, cell };
    await app.room.update((d) => (d.moves.length === index ? next : null));
    return;
  }
  const before = app.state;
  app.state = applyMove(before, cell);
  afterMove(before, cell, true);
}

function afterMove(before, cell, local) {
  if (app.cl) {
    app.pre = [];
    $("coach").classList.remove("choose");
    const n = (st) => st.rs.mod.view(st.core).cells.filter((c) => c.p).length;
    present();
    n(app.state) < n(before) + (before.rs.game.rules.module === "morris" || before.rs.game.rules.module === "go" ? 0 : 0) && before.rs.game.rules.module !== "reversi" ? sfx.capture(1) : sfx.plant(seatToMove(before));
    if (isOver(app.state)) return finish();
    if (app.mode !== "online") persist();
    const nx = seatToMove(app.state);
    if (!app.seats[nx]?.ai && app.mode !== "pass" && !local) sfx.yourTurn();
    return runAI();
  }
  const seat = seatToMove(before);
  const after = app.state;
  const L = light(after);
  const prevL = light(before);
  present();
  scene.pulse(cell, seat);
  (after.h[cell] === 1 ? sfx.plant : sfx.raise)(after.h[cell] === 1 ? seat : after.h[cell]);
  if (L.score[seat] > prevL.score[seat] + 2) setTimeout(() => sfx.capture(L.score[seat] - prevL.score[seat]), 160);
  if (local && app.coach === 1) {
    app.coach = 2;
    setTimeout(() => app.coach === 2 && ((app.coach = 3), renderHud()), 5200);
  }
  if (app.coach === 3 && after.h[cell] > 1) app.coach = 4;
  if (isOver(after)) return finish();
  if (app.mode !== "online") persist();
  renderHud();
  const next = seatToMove(after);
  if (!app.seats[next]?.ai && !hot() && !local) sfx.yourTurn();
  runAI();
}

// ---------------------------------------------------------------- AI driver
async function runAI() {
  if (!app.state || app.over) return;
  const seat = seatToMove(app.state);
  const p = app.seats[seat];
  if (!p?.ai) return;
  if (app.mode === "online" && mySeat() < 0) return; // spectators don't drive
  const token = app.state.turn;
  if (app.aiToken === token) return;
  app.aiToken = token;
  app.busy = true;
  renderHud();
  await sleep(app.cl ? 450 : app.mode === "online" ? 900 + (seat % 3) * 300 : 750);
  app.busy = false;
  if (!app.state || app.state.turn !== token || app.over) return;
  const cell = app.cl ? await aiMove(app.state, p.ai) : chooseMove(app.state, p.ai);
  if (!app.state || app.state.turn !== token || app.over) return;
  await commit(cell, "ai");
}

// ---------------------------------------------------------------- HUD
function renderHud() {
  const st = app.state;
  $("hud").hidden = !st;
  $("bar").hidden = !st;
  document.body.classList.toggle("has-bar", !!st);
  if (!st) {
    $("status").hidden = true;
    return;
  }
  if (app.cl) return renderHudClassic();
  const L = light(st);
  const turnSeat = seatToMove(st);
  let ps = "";
  for (let i = 0; i < st.n; i++) {
    const p = app.seats[i];
    const on = i === turnSeat;
    const left = st.turnsEach - Math.floor((st.turn + st.n - 1 - i) / st.n);
    let sc = L.score[i];
    ps += `<div class="chip glass${on ? " on" : ""}" role="listitem" style="--c:${SEAT_COLORS[i]}" aria-label="${esc(p.name)}, ${sc} tiles${on ? ", to move" : ""}">${badge(i)}<span><div class="nm">${esc(p.name)}</div><div class="sub">${p.ai ? "AI · " : ""}${Math.max(0, left)} left</div></span><span class="sc">${sc}</span></div>`;
  }
  $("players").innerHTML = ps;
  // status
  const status = $("status");
  status.hidden = app.over;
  if (!app.over) {
    const mine = canAct();
    const turnNo = `Turn ${st.turn + 1}/${totalTurns(st)}`;
    let text;
    if (app.mode === "online" && mySeat() < 0) text = `Watching · ${seatName(turnSeat)} to move`;
    else if (mine) text = hot() ? `${seatName(turnSeat)}'s turn` : "Your turn";
    else if (app.seats[turnSeat]?.ai) text = `${seatName(turnSeat)} is thinking`;
    else text = `Waiting for ${seatName(turnSeat)}`;
    status.style.setProperty("--c", SEAT_COLORS[turnSeat]);
    status.className = "glass";
    status.innerHTML = `<i></i><span>${esc(text)}</span><span style="color:var(--dim);font-weight:500">${turnNo}</span>`;
  }
  // actions
  const showConfirm = app.sel >= 0 && canAct();
  const c = $("btn-confirm");
  c.disabled = !showConfirm;
  $("btn-cancel").disabled = !showConfirm;
  if (showConfirm) {
    const seat = turnSeat;
    const raise = st.h[app.sel] > 0;
    const after = light(applyMove(st, app.sel)).score[seat];
    const d = after - L.score[seat];
    c.style.setProperty("--c", SEAT_COLORS[seat]);
    const mv = moveAt(st, app.sel, seat);
    c.innerHTML = `${raise ? `${esc(mv.label)} to ${Math.min(app.rs.maxLevel, st.h[app.sel] + (mv.add || 1))}` : `${esc(mv.label)} ${esc(app.game.piece.name.toLowerCase())}`}<small>${d > 0 ? "+" + d : d === 0 ? "±0" : d} tiles for ${esc(seatName(seat).split(" ")[0])}</small>`;
  }
  // coach
  const coach = $("coach");
  const show = !app.profile.coached && canAct() && app.coach < 4 && !!app.game.text.coach?.length;
  coach.hidden = !show;
  if (show) {
    coach.className = "glass";
    const lines = app.game.text.coach || [];
    coach.innerHTML = esc(lines[Math.min(app.coach, lines.length - 1)] || "");
  }
  $("btn-sound").classList.toggle("off", isMuted());
  xr.update?.();
}

// ---------------------------------------------------------------- games
function begin(mode, seats, opts = {}) {
  app.mode = mode;
  app.seats = seats;
  app.over = false;
  app.sel = -1;
  app.busy = false;
  app.aiToken = -1;
  app.level = opts.level || "normal";
  if (!app.game || app.game.id !== (opts.game || app.picked).id || opts.game) loadGame(opts.game || app.picked);
  app.state = opts.moves ? replay(app.rs, seats.length, opts.seed, opts.moves) : newGame(app.rs, seats.length, opts.seed ?? (Math.random() * 2 ** 31) | 0);
  closeScreen();
  if (!app.cl) {
    scene.setView(viewOf(app.state), { instant: true });
    scene.home();
  } else if (app.b3) app.b3.setGame(app.rs.mod, app.game, app.state.core, colorsOf());
  present({ instant: true });
  if (app.mode !== "online") persist();
  runAI();
  if (canAct()) setTimeout(sfx.yourTurn, 300);
}

function startSolo(opp, level) {
  const seats = [{ name: "You", ai: null, id: me.id }];
  for (let i = 0; i < opp; i++) seats.push({ name: AI_NAMES[i], ai: level, id: "ai" + i });
  if (app.game?.id !== app.picked.id) loadGame(app.picked);
  begin("solo", seats, { level });
}
function startPass(n) {
  begin("pass", Array.from({ length: n }, (_, i) => ({ name: pnames(app.picked)[i], ai: null, id: "h" + i })));
}

function resumeSolo(save) {
  const s = save.solo;
  begin("solo", s.seats, { seed: s.seed, moves: s.moves, level: s.level, game: s.game || games.find((g) => g.id === s.gameId) || games[0] });
}

/** A finished online room counts once, however often it is opened again. */
function countedBefore() {
  if (app.mode !== "online") return false;
  const rated = app.profile.rated || [], id = app.doc.id;
  if (app.endedHandled === id || rated.includes(id)) return true;
  app.profile.rated = [...rated.slice(-49), id];
  return false;
}
function playAgain() {
  if (app.mode === "solo") return startSolo(app.seats.length - 1, app.level);
  if (app.mode === "live") return begin("live", app.seats); // the phones keep their hands
  startPass(app.seats.length);
}

async function finish() {
  app.over = true;
  const st = app.state;
  const L = app.cl ? { score: [0, 0] } : light(st);
  const w = winners(st);
  const E = app.cl ? app.rs.mod.end(st.core) : null;
  if (E) E.score.forEach((v, i) => (L.score[i] = v));
  const mine = mySeat();
  const youSeat = hot() ? -1 : mine;
  let ratingLine = "";
  if (youSeat >= 0 && !countedBefore()) {
    const result = w.includes(youSeat) ? (w.length > 1 ? 0.5 : 1) : 0;
    const opp = app.seats.filter((_, i) => i !== youSeat).map((p) => (p.ai ? LEVEL_RATING[p.ai] : 1000));
    const avg = opp.reduce((a, b) => a + b, 0) / opp.length;
    const before = app.profile.rating;
    app.profile.rating = rate(before, avg, result);
    app.profile.games++;
    if (result === 1) app.profile.wins++;
    app.profile.best = Math.max(app.profile.best, L.score[youSeat]);
    const per = (app.profile.per ||= {});
    const g = (per[app.game.id] ||= { games: 0, wins: 0, best: 0 });
    g.games++;
    if (result === 1) g.wins++;
    g.best = Math.max(g.best, L.score[youSeat]);
    app.profile.coached = true;
    ratingLine = `Rating ${app.profile.rating} (${app.profile.rating - before >= 0 ? "+" : ""}${app.profile.rating - before})`;
    app.endedHandled = app.doc?.id || "local";
    Bridge.score(app.profile.rating, { game: app.game.id, result: result === 1 ? "win" : result === 0.5 ? "draw" : "loss", tiles: L.score[youSeat], mode: app.mode, players: st.n });
    persist();
    result === 0 ? sfx.lose() : sfx.win();
  } else sfx.win();
  present();
  $("status").hidden = true;
  await sleep(1100);
  const order = [...L.score.keys()].sort((a, b) => L.score[b] - L.score[a]);
  const why = E ? ` (${E.why})` : "";
  const headline = (app.cl && w.length === 2 ? `A draw${why}` : "") || (app.cl && youSeat >= 0 && w[0] !== youSeat ? `${seatName(w[0])} wins${why}` : "") || (app.cl && youSeat >= 0 ? `You win${why}` : "") || (app.cl ? `${seatName(w[0])} wins${why}` : "") || (w.length === st.n ? "A perfect draw" : w.length > 1 ? "Shared victory" : youSeat >= 0 ? (w[0] === youSeat ? "You win" : `${seatName(w[0])} wins`) : `${seatName(w[0])} wins`);
  screen(
    `<div class="card glass end"><div class="crowns">${w.map((i) => (app.cl ? `<span class="badge" style="background:${colorsOf()[i]}"></span>` : badge(i))).join("")}</div><h2>${esc(headline)}</h2>
    <div class="plist">${order.map((i) => `<div class="sc-row${w.includes(i) ? " win" : ""}" style="--c:${app.cl ? colorsOf()[i] : SEAT_COLORS[i]}">${app.cl ? `<span class="badge" style="background:${colorsOf()[i]}"></span>` : badge(i)}<span>${esc(seatName(i))}</span><b>${L.score[i]}</b></div>`).join("")}</div>
    ${ratingLine ? `<p class="sub-note">${esc(ratingLine)}</p>` : ""}
    <div class="menu">${app.mode !== "online" ? '<button class="btn main" data-a="again">Play again</button>' : ""}<button class="btn" data-a="board">Look at the board</button><button class="btn" data-a="menu">Menu</button></div></div>`,
    (s) => {
      s.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "again") playAgain();
        if (a === "board") closeScreen();
        if (a === "menu") (dropRoom(), showMenu());
      };
    },
  );
}
/** Off the room's screen: its changes stop arriving, so they can't be drawn (or saved) over the next board. The room itself is kept. */
function dropRoom() {
  app.room?.close();
  app.room = app.doc = null;
}

// ---------------------------------------------------------------- online
// `ref`: a new room's code (create), the invite or code to join, or empty to come back to the room Utopia kept for us.
async function enterRoom(ref, { create, rejoin = false }) {
  if (!create) screen(`<div class="card glass"><div class="logo"><p>${rejoin ? "Returning to your room" : "Joining"}</p>${Bridge.standalone() && ref ? `<p class="big-code">${esc(ref)}</p>` : ""}</div><p class="sub-note">Looking for your friends… this can take a few seconds.</p></div>`);
  await app.leaving; // Utopia knows one room for this game: leaving the last must not end this one
  try {
    const seed = (Math.random() * 2 ** 31) | 0;
    app.room = await Bridge.openRoom(rejoin && !Bridge.standalone() ? "" : ref, create ? newRoom(ref, me, seed, app.picked, Date.now()) : null, me);
  } catch (e) {
    toast(`Couldn't open that room: ${String(e?.message || e).slice(0, 120)}`, 6000);
    return showMenu();
  }
  if (!app.room.get()) {
    toast("No room found. Check the invite, and that the host has Utopia open.", 6000);
    app.room.close();
    app.room = null;
    return showMenu();
  }
  app.mode = "online";
  app.endedHandled = null;
  app.pending = null;
  const room = app.room;
  room.subscribe((doc) => app.room === room && onDoc(doc)); // not over the menu, once left
  if (!create && app.room.get().status === "lobby" && seatOf(app.room.get(), me.id) < 0) await app.room.update((d) => join(d, me, Date.now()));
  app.saved = { ...(app.saved || {}), lastRoom: app.room.id };
  persist();
  onDoc(app.room.get());
}

function onDoc(doc) {
  const prev = app.doc;
  if (!app.game || app.game.id !== doc.game.id || JSON.stringify(app.game) !== JSON.stringify(doc.game)) {
    const ok = parseBoardGame(doc.game);
    if (!ok.ok) {
      toast("This room's game file is not valid: " + ok.problems[0], 6000);
      return;
    }
    loadGame(ok.game);
  }
  app.doc = doc;
  if (doc.status === "lobby") {
    app.state = null;
    renderHud();
    return showLobby(doc);
  }
  const { state } = stateOf(doc);
  app.seats = doc.players.map((p) => ({ name: p.name, ai: p.ai || null, id: p.id }));
  const before = app.state;
  // lost-move check: someone else's move took our slot
  if (app.pending) {
    const m = doc.moves[app.pending.index];
    if (m) {
      if (m[1] !== me.id) {
        const who = doc.players.find((p) => p.id === m[1])?.name || "Someone";
        toast(`${who} moved first. Your move was undone, choose again.`, 4200);
        sfx.nope();
      }
      app.pending = null;
    }
  }
  const wasLobby = !prev || prev.status === "lobby";
  app.state = state;
  app.over = isOver(state);
  if (wasLobby && !app.over) {
    app.sel = -1;
    closeScreen();
    scene.home();
    present({ instant: true });
    runAI();
    if (canAct()) sfx.yourTurn();
    return;
  }
  const grew = before ? state.moves.length - before.moves.length : state.moves.length;
  const same = before && before.moves.every((m, i) => state.moves[i] === m);
  if (!before || !same || grew > 1 || grew < 0) {
    app.sel = -1;
    present({ instant: true });
    if (app.over) finish();
    else runAI();
    return;
  }
  if (grew === 1) {
    if (app.sel >= 0 && (!isLegal(state, app.sel) || !canAct())) app.sel = -1;
    afterMove(before, state.moves[state.moves.length - 1], false);
    if (canAct()) {
      toast("Your turn");
    }
  } else if (app.over && !prev?.over) finish();
  else present();
}

function inviteLink(code) {
  const u = new URL(location.href);
  u.search = "";
  u.hash = "";
  u.searchParams.set("room", code);
  return u.toString();
}

/** The others hear it first, or the host starts with someone who is gone and the game waits for them; for 5 seconds at most. */
async function leaveLobby(room) {
  await Promise.race([room.update((d) => leave(d, me.id, Date.now())), new Promise((r) => setTimeout(r, 5000))]).catch(() => undefined);
  await room.leave();
}

function showLobby(doc) {
  const imHost = doc.players[0]?.id === me.id;
  const full = doc.players.length >= doc.max;
  const code = doc.id;
  const shareText = Bridge.standalone() ? "" : app.room.invite();
  screen(
    `<div class="card glass"><button class="back" data-a="leave">‹ Leave room</button>
    <div class="logo"><p>Room code</p><p class="big-code">${esc(code)}</p></div>
    ${shareText ? `<textarea id="invite" class="paste" rows="3" readonly spellcheck="false" aria-label="Invite for your friends">${esc(shareText)}</textarea>` : ""}
    <button class="btn" data-a="copy"><span class="ic"><svg viewBox="0 0 24 24"><path d="M16 1H4a2 2 0 00-2 2v14h2V3h12V1zm3 4H8a2 2 0 00-2 2v14a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2zm0 16H8V7h11v14z"/></svg></span><span>Copy invite${Bridge.standalone() ? " link" : ""}<small>Send it to friends on any device</small></span></button>
    <div class="plist">${doc.players.map((p, i) => `<div class="prow" style="--c:${SEAT_COLORS[i]}">${badge(i)}<span class="nm">${esc(p.name)}${p.id === me.id ? " (you)" : ""}</span><span class="tag">${p.ai ? "AI · " + esc(p.ai) : i === 0 ? "host" : "joined"}</span></div>`).join("")}
    ${Array.from({ length: Math.max(0, 2 - doc.players.length) }, () => '<div class="prow" style="opacity:.5"><span class="nm">Waiting for a player…</span></div>').join("")}</div>
    ${imHost ? `<div class="row"><button class="btn" style="flex:1" data-a="ai" ${full ? "disabled" : ""}>+ Add AI</button><button class="btn main" style="flex:1" data-a="go" ${doc.players.length < 2 ? "disabled" : ""}>Start game</button></div>` : '<p class="sub-note">Waiting for the host to start. You can close this tab and come back, the room keeps your place.</p>'}
    </div>`,
    (s) => {
      s.onclick = async (e) => {
        const b = e.target.closest("[data-a]");
        const a = b?.dataset.a;
        if (!a || b.disabled) return;
        unlockAudio();
        if (a === "leave") {
          const room = app.room;
          app.room = null;
          app.doc = null;
          app.mode = null;
          showMenu();
          app.leaving = leaveLobby(room);
        }
        if (a === "copy") {
          const link = Bridge.standalone() ? inviteLink(code) : shareText;
          try {
            await navigator.clipboard.writeText(link);
            toast("Invite copied");
          } catch {
            // a sealed game may not touch the clipboard: the invite is in the box above to select and copy
            s.querySelector("#invite")?.select();
            toast(Bridge.standalone() ? `Share code ${code}` : "Select the invite above and copy it", 4000);
          }
          if (navigator.share && Bridge.standalone()) navigator.share({ title: app.game.name, text: `Join my ${app.game.name} room: ${code}`, url: link }).catch(() => {});
        }
        if (a === "ai") {
          const k = app.room.get().players.filter((p) => p.ai).length;
          await app.room.update((d) => join(d, { id: "ai-" + code + k, name: AI_NAMES[k % 4], ai: "normal" }, Date.now()));
        }
        if (a === "go") await app.room.update((d) => start(d));
      };
    },
  );
}

// ---------------------------------------------------------------- menus
function menuCard(inner) {
  const g = app.picked;
  return `<div class="card glass"><div class="logo"><div class="crowns">${(app.cl ? [0, 1] : [0, 1, 2, 3]).map((i) => (app.cl ? `<span class="badge" style="background:${colorsOf()[i]}"></span>` : badge(i))).join("")}</div><h1>${esc(g.name)}</h1><p>${esc(g.tagline || "")}</p></div>${inner}</div>`;
}
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  people: '<svg viewBox="0 0 24 24"><path d="M16 11a3 3 0 100-6 3 3 0 000 6zm-8 0a3 3 0 100-6 3 3 0 000 6zm0 2c-2.300 0-7 1.200-7 3.500V19h14v-2.500C15 14.200 10.300 13 8 13zm8 0c-.3 0-.6 0-1 .1 1.200.9 2 2 2 3.400V19h6v-2.500c0-2.300-4.700-3.500-7-3.500z"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm6.900 6h-2.900a15 15 0 00-1.300-3.600A8 8 0 0118.900 8zM12 4c.8 1.200 1.500 2.500 1.900 4h-3.800c.4-1.500 1.100-2.800 1.900-4zM4.300 14a8 8 0 010-4h3.400a16 16 0 000 4H4.300zm.8 2h2.900c.3 1.300.8 2.500 1.300 3.600A8 8 0 015.100 16zM8 8H5.100a8 8 0 014-3.600C8.600 5.500 8.200 6.700 8 8zm4 12c-.8-1.200-1.500-2.500-1.900-4h3.800c-.4 1.500-1.100 2.800-1.900 4zm2.300-6H9.700a14 14 0 010-4h4.600a14 14 0 010 4zm.4 5.600c.5-1.100 1-2.300 1.300-3.600h2.900a8 8 0 01-4.200 3.600zM16.400 14a16 16 0 000-4h3.400a8 8 0 010 4h-3.400z"/></svg>',
  help: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 16h-2v-2h2v2zm1.800-7.800l-.9.9c-.7.7-.9 1.200-.9 2.300h-2v-.5c0-1 .3-1.800.9-2.400l1.200-1.300a1.600 1.600 0 10-2.800-1.100h-2a3.600 3.600 0 117.500 2.100z"/></svg>',
  paste: '<svg viewBox="0 0 24 24"><path d="M19 2h-4.200A3 3 0 009.200 2H5a2 2 0 00-2 2v16a2 2 0 002 2h14a2 2 0 002-2V4a2 2 0 00-2-2zm-7 0a1 1 0 110 2 1 1 0 010-2zm5 16H7v-2h10v2zm0-4H7v-2h10v2zm0-4H7V8h10v2z"/></svg>',
  resume: '<svg viewBox="0 0 24 24"><path d="M13 3a9 9 0 00-9 9H1l4 4 4-4H6a7 7 0 117 7v2a9 9 0 000-18zm-1 5v5l4 2 .8-1.300-3.300-1.700V8z"/></svg>',
};

/** Phones as hands needs hands to lay out, which classic games do not have yet. */
const handsOffered = () => Bridge.live() && !app.cl;
function showMenu() {
  endLive();
  app.state = null;
  app.over = false;
  app.mode = app.room ? "online" : null;
  renderHud();
  $("status").hidden = true;
  // a calm demo island behind the menu
  if (!app.game || JSON.stringify(app.game) !== JSON.stringify(app.picked)) loadGame(app.picked);
  if (app.cl) previewClassic();
  else {
    const n0 = Math.min(3, app.picked.players.max);
    let demo = newGame(app.rs, n0, 7);
    for (let i = 0; i < 3 * n0; i++) demo = applyMove(demo, chooseMove(demo, "normal"));
    scene.setView(viewOf(demo), { instant: false });
    scene.setSelected(-1);
  }
  const save = app.saved;
  const p = app.profile;
  screen(
    menuCard(`<div class="label">Game</div>${seg("game", [...games, ...(games.includes(app.picked) ? [] : [app.picked])].map((g) => [g.id, esc(g.name)]), app.picked.id)}<div class="menu">
      ${save?.solo ? `<button class="btn main" data-a="resume"><span class="ic">${ICON.resume}</span><span>Continue game<small>${save.solo.seats.length - 1} AI, ${save.solo.moves.length} moves played</small></span></button>` : ""}
      ${save?.lastRoom ? `<button class="btn ${save?.solo ? "" : "main"}" data-a="rejoin"><span class="ic">${ICON.globe}</span><span>Return to room ${esc(save.lastRoom)}<small>Pick up where your friends left off</small></span></button>` : ""}
      <button class="btn ${save?.solo || save?.lastRoom ? "" : "main"}" data-a="solo"><span class="ic">${ICON.play}</span><span>Play against the AI<small>Easy, Normal or Hard</small></span></button>
      <button class="btn" data-a="pass"><span class="ic">${ICON.people}</span><span>Pass and play<small>${app.picked.players.min} to ${app.picked.players.max} people, one screen</small></span></button>
      ${handsOffered() ? `<button class="btn" data-a="live"><span class="ic">${ICON.people}</span><span>Phones as hands<small>Each player plays from their own phone</small></span></button>` : ""}
      <button class="btn" data-a="online"><span class="ic">${ICON.globe}</span><span>Online room<small>Friends on phone, desktop or VR</small></span></button>
      <button class="btn" data-a="help"><span class="ic">${ICON.help}</span><span>How to play<small>About 30 seconds</small></span></button>
      <button class="btn" data-a="paste"><span class="ic">${ICON.paste}</span><span>Use your own game<small>Paste a Board game file</small></span></button>
    </div><div class="row"><span class="label" style="margin:0 6px 0 2px">Look</span>${seg("look", [["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]], app.theme || "auto")}</div><p class="sub-note">${p.games ? `Rating ${p.rating} · ${p.wins} wins in ${p.games} games` : "Calm, turn-based, no timers. Play at your own pace."}</p>`),
    (s) => {
      s.onclick = (e) => {
        const pick = e.target.closest("[data-seg=game] button");
        if (pick) {
          app.picked = [...games, app.picked].find((g) => g.id === pick.dataset.v) || app.picked;
          app.pre = [];
          return showMenu();
        }
        const look = e.target.closest("[data-seg=look] button");
        if (look) {
          app.theme = look.dataset.v === "auto" ? null : look.dataset.v;
          try {
            app.theme ? localStorage.setItem(THEME_KEY, app.theme) : localStorage.removeItem(THEME_KEY);
          } catch {
            /* ignore */
          }
          return showMenu();
        }
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (!a) return;
        unlockAudio();
        ({ paste: showPaste, resume: () => resumeSolo(save), rejoin: () => enterRoom(save.lastRoom, { create: false, rejoin: true }), solo: showSolo, pass: showPass, live: showLive, online: showOnline, help: showHelp })[a]?.();
      };
    },
  );
}

function seg(name, opts, sel) {
  return `<div class="seg${name === "game" ? " wrap" : ""}" data-seg="${name}" role="group">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(sel)}">${l}</button>`).join("")}</div>`;
}
function bindSeg(s, vals) {
  s.querySelectorAll("[data-seg]").forEach((g) => {
    g.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      vals[g.dataset.seg] = b.dataset.v;
      g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    };
  });
}

function showSolo() {
  const v = { opp: "1", level: "normal" };
  screen(
    `<div class="card glass"><button class="back" data-a="back">‹ Back</button><div class="label">Opponents</div>${seg("opp", Array.from({ length: app.picked.players.max - 1 }, (_, i) => [i + 1, String(i + 1)]), 1)}<div class="label">Level</div>${seg("level", [["easy", "Easy"], ["normal", "Medium"], ["hard", "Hard"]], "normal")}<button class="btn main" data-a="go"><span class="ic">${ICON.play}</span><span>Start<small>You play ${esc(pnames(app.picked)[0])} and go first</small></span></button></div>`,
    (s) => {
      bindSeg(s, v);
      s.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "back") showMenu();
        if (a === "go") startSolo(Number(v.opp), v.level);
      };
    },
  );
}
// ---------------------------------------------------------------- phones as hands (ADR 0032)
let hands = null; // { off: [stop listening…], who: Map(id → player), sent: Map(id → last layout), where }
function endLive() {
  if (!hands) return;
  hands.off.forEach((f) => f());
  Bridge.live()?.close().catch(() => undefined);
  hands = null;
}
/** Each phone gets the map: its seat's legal tiles live on its turn, dimmed otherwise. Only what changed is sent. */
function syncHands() {
  if (!hands || app.mode !== "live" || !app.state) return;
  const names = app.seats.map((s) => s.name);
  hands.where ??= spots(app.rs);
  app.seats.forEach((p, seat) => {
    const l = handLayout(app.rs, app.state, seat, names, hands.where), j = JSON.stringify(l);
    if (hands.sent.get(p.id) === j) return;
    hands.sent.set(p.id, j);
    Bridge.live().layout(l, p.id).catch(() => hands.sent.delete(p.id));
  });
}
function onHand({ from, m }) {
  if (m.k !== "pick" || app.mode !== "live" || !app.state || app.over) return;
  const seat = app.seats.findIndex((p) => p.id === from.id);
  if (seat < 0 || seat !== seatToMove(app.state)) return void Bridge.live().send("Not your turn yet", from.id).catch(() => undefined);
  select(Number(m.id)); // the same as a tap on the board: the first tap shows it, the second confirms
}
function showLive() {
  const L = Bridge.live(), g = app.picked;
  endLive();
  hands = { off: [], who: new Map(), sent: new Map(), where: null };
  let code = "", problem = "";
  const draw = () => {
    if (app.state) return;
    const list = [...hands.who.values()].sort((a, b) => a.seat - b.seat).slice(0, g.players.max);
    screen(
      `<div class="card glass"><button class="back" data-a="back">‹ Back</button>
      <div class="logo"><p>Phones as hands</p><p class="big-code">${esc(code || "…")}</p></div>
      <p class="sub-note">${problem ? esc(problem) : `Scan the code above the board with Utopia, or type it in Utopia's box on each phone, then let each player in. ${g.players.min} to ${g.players.max} players.`}</p>
      <div class="plist">${list.map((p, i) => `<div class="prow" style="--c:${SEAT_COLORS[i]}">${badge(i)}<span class="nm">${esc(p.name)}</span></div>`).join("")}</div>
      <button class="btn main" data-a="go"${list.length >= g.players.min ? "" : " disabled"}>Start</button></div>`,
      (s) => {
        s.onclick = (e) => {
          const a = e.target.closest("[data-a]")?.dataset.a;
          if (a === "back") (endLive(), showMenu());
          if (a === "go" && list.length >= g.players.min) begin("live", list.map((p) => ({ name: p.name, ai: null, id: p.id })));
        };
      },
    );
  };
  hands.off.push(
    L.on("join", (e) => (hands.who.set(e.player.id, e.player), draw())),
    L.on("leave", (e) => (app.state ? toast(`${e.player.name} left. Tap the board to play their turns.`, 5000) : (hands.who.delete(e.player.id), draw()))),
    L.on("input", onHand),
  );
  L.host({ layout: { title: "Waiting for the game to start" }, max: g.players.max }).then((r) => ((code = r.code), draw()), (e) => ((problem = String(e.message || e)), draw()));
  draw();
}
function showPass() {
  const v = { n: String(app.picked.players.min) };
  screen(
    `<div class="card glass"><button class="back" data-a="back">‹ Back</button><div class="label">Players on this screen</div>${seg("n", playerCounts(app.picked).map((n) => [n, String(n)]), app.picked.players.min)}<button class="btn main" data-a="go"><span class="ic">${ICON.people}</span><span>Start<small>Take turns on the same device</small></span></button></div>`,
    (s) => {
      bindSeg(s, v);
      s.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "back") showMenu();
        if (a === "go") startPass(Number(v.n));
      };
    },
  );
}
function showOnline() {
  screen(
    `<div class="card glass"><button class="back" data-a="back">‹ Back</button>
    <button class="btn main" data-a="create"><span class="ic">${ICON.globe}</span><span>Create a room<small>You get an invite to send</small></span></button>
    <div class="label">or join with ${Bridge.standalone() ? "a code" : "an invite"}</div>${Bridge.standalone() ? '<input class="code" id="code" maxlength="9" placeholder="TIDE-XXXX" autocomplete="off" autocapitalize="characters" aria-label="Room code">' : '<textarea class="paste" id="code" rows="3" spellcheck="false" placeholder="Paste the invite from your friend" aria-label="Room invite"></textarea>'}
    <button class="btn" data-a="join">Join room</button>
    <p class="sub-note">${Bridge.standalone() ? "Standalone mode: rooms work between tabs of this browser." : "Rooms sync through Utopia, end-to-end encrypted. Moves can take a while to arrive, and that is fine."}</p></div>`,
    (s) => {
      s.onclick = async (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "back") showMenu();
        if (a === "create") enterRoom(Bridge.newCode(), { create: true });
        if (a === "join") {
          const v = s.querySelector("#code").value.trim();
          const c = v.toUpperCase();
          if (!Bridge.standalone()) {
            if (v.length >= 4) enterRoom(v, { create: false });
          } else if (c.length >= 4) enterRoom(c.includes("-") ? c : "TIDE-" + c, { create: false });
        }
      };
    },
  );
}

function showPaste() {
  screen(
    `<div class="card glass"><button class="back" data-a="back">‹ Back</button><div class="label">Board game file (JSON)</div>
    <textarea id="paste" class="paste" rows="9" spellcheck="false" aria-label="Board game file" placeholder='{ "v": 1, "id": "my-game", ... }'></textarea>
    <div id="problems" class="problems" role="status"></div>
    <button class="btn main" data-a="go">Check and use</button>
    <p class="sub-note">A game file holds no code. The assistant can write one from a description; the format is the game.board contract.</p></div>`,
    (s) => {
      s.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "back") showMenu();
        if (a !== "go") return;
        let json;
        try {
          json = JSON.parse(s.querySelector("#paste").value);
        } catch (err) {
          s.querySelector("#problems").textContent = "That is not valid JSON: " + err.message;
          return;
        }
        const r = parseBoardGame(json);
        if (!r.ok) {
          s.querySelector("#problems").innerHTML = r.problems.map((x) => `<div>• ${esc(x)}</div>`).join("");
          return;
        }
        app.picked = r.game;
        showMenu();
      };
    },
  );
}

function showHelp() {
  screen(
    `<div class="card glass help"><h2>How to play</h2><ol>${(app.game || app.picked).text.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ol>
    <p class="kbd">Desktop: click a tile, click again or press Enter · Esc cancels · 1 2 3 change view · M mutes<br>Phone: tap, drag to turn the island, pinch to zoom · VR: point and squeeze the trigger</p>
    <button class="btn main" data-a="ok">Got it</button></div>`,
    (s) => {
      s.onclick = (e) => {
        if (e.target.closest("[data-a]")) app.state ? closeScreen() : showMenu();
      };
    },
  );
}

// ---------------------------------------------------------------- input
const cv = $("c");
let down = null;
function bindBoard3d() {
  const c3 = $("c3");
  let d = null;
  c3.addEventListener("pointerdown", (e) => ((d = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, multi: !!d }), unlockAudio()));
  c3.addEventListener("pointerup", (e) => {
    const k = d;
    d = null;
    if (k && !k.multi && e.pointerId === k.id && !app.b3.renderer.xr.isPresenting && Math.hypot(e.clientX - k.x, e.clientY - k.y) < 9 && performance.now() - k.t < 600) tapClassic(app.b3.pick(e.clientX, e.clientY));
  });
  c3.addEventListener("pointercancel", () => (d = null));
  addEventListener("resize", () => app.b3?.resize());
}
$("board2d").addEventListener("click", (e) => {
  const r = e.target.closest(".hit");
  unlockAudio();
  if (r) tapClassic(Number(r.dataset.c));
});
cv.addEventListener("pointerdown", (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, multi: down ? true : false };
  unlockAudio();
});
cv.addEventListener("pointerup", (e) => {
  const d = down;
  down = null;
  if (!d || d.multi || e.pointerId !== d.id || scene.renderer.xr.isPresenting) return;
  if (app.cl) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9 && performance.now() - d.t < 600) {
    if (app.state) select(scene.pick(e.clientX, e.clientY));
  }
});
cv.addEventListener("pointercancel", () => (down = null));
cv.addEventListener("pointermove", (e) => {
  if (app.cl) return;
  if (e.pointerType !== "mouse" || e.buttons || !app.state) return;
  const c = scene.pick(e.clientX, e.clientY);
  scene.setHover(c >= 0 && canAct() && isLegal(app.state, c) ? c : -1);
  cv.style.cursor = c >= 0 ? "pointer" : "grab";
});
cv.addEventListener("pointerleave", () => scene.setHover(-1));

addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  unlockAudio();
  const k = e.key;
  if (!$("screen").hidden) {
    if (k === "Escape" && app.state) closeScreen();
    return;
  }
  if (k === "Enter" || k === " ") {
    if (app.sel >= 0 && document.activeElement?.tagName !== "BUTTON") {
      e.preventDefault();
      confirm();
    }
  } else if (k === "Escape") {
    app.sel >= 0 ? cancel() : app.state && showPause();
  } else if (app.cl && (k === "2" || k === "3")) setViewMode(k === "2" ? "2d" : "3d");
  else if (k === "1" || k === "2" || k === "3") scene.setView3(...scene.views[k]);
  else if (k === "m" || k === "M") toggleSound();
  else if (k === "h" || k === "H") showHelp();
  else if (k.startsWith("Arrow") && app.state && canAct() && !app.cl) {
    const cells = app.rs.cells;
    const cur = app.sel >= 0 ? cells[app.sel] : cells[Math.floor(cells.length / 2)];
    const dq = k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0;
    const dr = k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0;
    const i = cells.findIndex((c) => c.a === cur.a + dq && c.b === cur.b + dr);
    if (i >= 0) {
      e.preventDefault();
      app.sel = i;
      sfx.tick();
      present();
    }
  }
});

function showPause() {
  screen(
    `<div class="card glass"><div class="menu"><button class="btn main" data-a="resume">Resume</button><button class="btn" data-a="help">How to play</button><button class="btn" data-a="menu">Main menu</button></div>${app.mode === "solo" ? '<p class="sub-note">Your game is saved. Continue it from the menu.</p>' : ""}</div>`,
    (s) => {
      s.onclick = (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "resume") closeScreen();
        if (a === "help") showHelp();
        if (a === "menu") {
          dropRoom();
          app.state = null;
          app.mode = null;
          showMenu();
        }
      };
    },
  );
}
function toggleSound() {
  setMuted(!isMuted());
  toast(isMuted() ? "Sound off" : "Sound on", 1200);
  renderHud();
}
$("btn-confirm").onclick = () => {
  unlockAudio();
  confirm();
};
$("btn-cancel").onclick = cancel;
$("btn-pass").onclick = () => app.cl && canAct() && commit([-1], app.mode === "online" ? me.id : null);
$("btn-sound").onclick = toggleSound;
$("btn-help").onclick = showHelp;
$("btn-theme").onclick = () => {
  app.theme = themeMode() === "light" ? "dark" : "light";
  try {
    localStorage.setItem(THEME_KEY, app.theme);
  } catch {
    /* ignore */
  }
  applyMode();
};
matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => !app.theme && applyMode());
$("btn-menu").onclick = showPause;
$("btn-view").onclick = () => {
  if (app.cl) return setViewMode(app.view === "2d" ? "3d" : "2d");
  app.viewIdx = (app.viewIdx % 3) + 1;
  scene.setView3(...scene.views[app.viewIdx]);
};

// ---------------------------------------------------------------- XR
const xr = setupXR({ scene, app, api: { select, confirm, cancel, canAct, seatName, light, seatToMove, SEAT_COLORS, CROWN } });

// ---------------------------------------------------------------- boot
(async function boot() {
  try {
    const saved = await Bridge.load();
    if (saved && saved.v === 1) {
      app.saved = saved;
      Object.assign(app.profile, saved.profile || {});
      Bridge.adopt(saved);
    }
  } catch {
    app.unread = true; // a first run loads nothing without failing
  }
  const q = new URLSearchParams(location.search);
  const want = q.get("game") || app.saved?.pick; // the Games hub names the game to open through the save slot
  if (want) app.picked = games.find((g) => g.id === want) || app.picked;
  if (app.saved?.pick) (delete app.saved.pick, persist());
  if (q.get("theme")) app.theme = q.get("theme");
  // Utopia keeps a room across reloads: a game in play picks up where it was
  if ((await Bridge.currentRoom())?.status === "play") return enterRoom("", { create: false, rejoin: true });
  if (q.get("room")) return enterRoom(q.get("room").toUpperCase(), { create: q.get("create") === "1" });
  if (q.get("auto") === "solo") return startSolo(Number(q.get("opp") || 1), q.get("level") || "normal");
  if (q.get("auto") === "pass") return startPass(Number(q.get("n") || 2));
  showMenu();
})();

