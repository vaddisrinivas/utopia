// Odd Pack, the host screen (TV, laptop or tablet): lobby, rounds with a timer, reveal, scoreboard. Phones are controllers (docs/decisions/0032-play-together-live.md): the shell shows the QR and code
// above this page and lets players in; this page only hears `join`, `leave` and `input` and sets what the phones show (`live.layout`). The game has no network.
import games from "engine:games";
import { tone } from "../../shared/audio.js";
import { count, deal, pay, settle, standings, winners } from "./rules.js";

const G = games[0], COLORS = [1, 3, 5, 4], CSS = ["#ff6b6b", "#ffd43b", "#69db7c", "#74c0fc"]; // controller colour slots 0-7 -> the same hues here
const app = document.getElementById("app"), u = window.utopia;
const S = { phase: "lobby", names: {}, scores: {}, picks: {}, round: 0, deck: [], left: 0, counts: [0, 0, 0, 0] };
let timer = 0;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const prompt = () => G.prompts[S.deck[S.round]];
const ids = () => Object.keys(S.names);

/** What every phone shows now; `to` is one player (their round points) or everyone. */
const tiles = (off) => prompt().a.map((a, i) => ({ id: "o" + i, label: a.slice(0, 24), c: COLORS[i], x: 0.22 + (i % 2) * 0.56, y: 0.3 + Math.floor(i / 2) * 0.4, ...(off ? { off: true } : {}) }));
const layout = (to) => {
  const l = S.phase === "pick" ? { title: prompt().q.slice(0, 60), pick: tiles(false) }
    : S.phase === "reveal" ? { title: to ? `You scored +${pay(S.counts)[S.picks[to]] ?? 0}` : "Round result", pick: tiles(true) }
    : { title: S.phase === "end" ? "Game over" : "Waiting for the host to start" };
  return u.live.layout(l, to).catch(() => {});
};
const tell = () => (S.phase === "reveal" ? Promise.all(ids().map(layout)) : layout());

function view() {
  const who = ids().map((id) => `<span class="chip ${S.picks[id] !== undefined ? "in" : ""}">${esc(S.names[id])}</span>`).join("");
  if (S.phase === "lobby") return `<h1>Odd Pack</h1><p class="muted">${esc(G.tagline)}. Scan the code, then pick the answer nobody else picks.</p><div class="who">${who || '<span class="chip">Waiting for players…</span>'}</div><button class="btn primary" id="go" ${ids().length < 2 ? "disabled" : ""}>Start (${G.rounds} rounds)</button>`;
  const rows = standings(S.scores, S.names), top = winners(rows);
  if (S.phase === "end") return `<h1>${esc(top.map((r) => r.name).join(" & "))} ${top.length > 1 ? "win" : "wins"}</h1><table>${rows.map((r, i) => `<tr class="${top.includes(r) ? "win" : ""}"><td>${i + 1}. ${esc(r.name)}</td><td>${r.pts}</td></tr>`).join("")}</table><button class="btn primary" id="go">Play again</button>`;
  const p = prompt(), max = Math.max(1, ...S.counts), reveal = S.phase === "reveal", pays = pay(S.counts);
  const opts = p.a.map((a, i) => `<div class="glass opt ${reveal && pays[i] === 3 ? "odd" : ""}" style="--c:${CSS[i]};--w:${reveal ? (S.counts[i] / max) * 100 : 0}%"><i></i><span>${esc(a)}</span>${reveal ? `<b>${S.counts[i]}</b>` : ""}</div>`).join("");
  return `<div class="round">Round ${S.round + 1} of ${G.rounds}</div><h2>${esc(p.q)}</h2><div class="opts">${opts}</div>${reveal ? "" : `<div class="clock"><i style="--w:${(S.left / G.seconds) * 100}%"></i></div>`}<div class="who">${who}</div>`;
}
const draw = () => (app.innerHTML = view(), document.getElementById("go")?.addEventListener("click", start));

function reveal() {
  clearInterval(timer);
  S.phase = "reveal"; S.counts = count(S.picks); S.scores = settle(S.scores, S.picks, S.counts);
  tone(660, { len: 0.2, type: "triangle" }); tone(880, { len: 0.3, at: 0.15, type: "triangle" });
  draw(); tell();
  setTimeout(() => (S.round + 1 < G.rounds ? next(1) : end()), 4500);
}
function next(step = 0) {
  S.round += step;
  S.phase = "pick"; S.picks = {}; S.left = G.seconds;
  draw(); layout();
  timer = setInterval(() => {
    S.left -= 0.25;
    if (S.left <= 3 && Math.abs(S.left - Math.round(S.left)) < 0.01) tone(440, { len: 0.06, vol: 0.04 });
    if (S.left <= 0 || (ids().length && ids().every((id) => S.picks[id] !== undefined))) return reveal();
    app.querySelector(".clock i")?.style.setProperty("--w", `${(S.left / G.seconds) * 100}%`);
  }, 250);
}
function end() {
  S.phase = "end"; draw(); layout();
  const top = standings(S.scores, S.names)[0];
  tone(523, { len: 0.2 }); tone(659, { len: 0.2, at: 0.2 }); tone(784, { len: 0.4, at: 0.4 });
  if (top) u.score(top.pts).catch(() => {});
  u.save({ v: 1, last: { at: Date.now(), standings: standings(S.scores, S.names) } }).catch(() => {});
}
function start() {
  S.scores = {}; S.round = 0; S.deck = deal(G.prompts, G.rounds, (Date.now() % 1e9) | 0); S.phase = "pick";
  next();
}

u.live.on("join", ({ player }) => { S.names[player.id] = player.name; tone(520, { len: 0.1 }); if (S.phase === "lobby") draw(); layout(player.id); });
u.live.on("leave", ({ player }) => { delete S.names[player.id]; delete S.picks[player.id]; draw(); });
u.live.on("input", ({ from, m }) => {
  if (m.k !== "pick" || S.phase !== "pick" || !S.names[from.id] || S.picks[from.id] !== undefined) return;
  S.picks[from.id] = +m.id.slice(1); tone(700, { len: 0.05, vol: 0.03 }); draw();
});
draw();
u.live.host({ layout: { title: "Waiting for the host to start" }, max: 12 }).catch(() => (app.innerHTML = '<h1>Odd Pack</h1><p class="muted">Open this game in Utopia to host it on a screen.</p>'));
