// The view layer for classic games: a 2D SVG board (the default on phones, sized to fit them), the lazy 3D board with AR and VR, and the AI worker.
// Rules live in src/mods; turn flow, rooms and menus live in main.js, which calls this with views and gets taps back.
// eslint-disable-next-line import/no-unresolved -- a virtual module made by build.mjs: the AI worker's bundled source
import WORKER_SRC from "board:worker";
import { chooseMove } from "./ai.js";

const PIECE = { // chess silhouettes, drawn in a 100 x 100 cell with the base at y 84
  P: '<circle cx="50" cy="33" r="13"/><path d="M39 52q11-9 22 0l5 20H34z"/><rect x="28" y="70" width="44" height="14" rx="5"/>',
  R: '<path d="M30 84h40v-9l-6-5V40h6V20h-9v7h-6v-7H45v7h-6v-7h-9v20h6v30l-6 5z"/>',
  B: '<path d="M50 14q15 14 9 33 9 11 4 23h8v14H29V70h8q-5-12 4-23-6-19 9-33z"/><path d="M44 40h12" stroke-width="3" class="cut"/>',
  N: '<path d="M30 84l4-22q-2-19 15-32l-5-12 12 7q23 4 20 31l-4 28z"/><circle cx="55" cy="38" r="3.500" class="cut"/>',
  Q: '<path d="M27 84L22 34l17 17 11-27 11 27 17-17-5 50z"/><circle cx="22" cy="30" r="5"/><circle cx="50" cy="19" r="5"/><circle cx="78" cy="30" r="5"/>',
  K: '<path d="M30 84l5-30q15-11 30 0l5 30z"/><rect x="45" y="12" width="10" height="30"/><rect x="36" y="21" width="28" height="10"/>',
};
const TEXT = { chess: "abcdefgh" };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const MORRIS = [[0, 0, 6, 0], [6, 0, 6, 6], [6, 6, 0, 6], [0, 6, 0, 0], [1, 1, 5, 1], [5, 1, 5, 5], [5, 5, 1, 5], [5, 1, 1, 1], [1, 5, 1, 1], [2, 2, 4, 2], [4, 2, 4, 4], [4, 4, 2, 4], [2, 4, 2, 2], [3, 0, 3, 2], [3, 4, 3, 6], [0, 3, 2, 3], [4, 3, 6, 3]];
export const DEFAULT_COLORS = ["#f1ead8", "#2a2a33"];
const darker = (hex) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.45).toString(16).padStart(2, "0")).join("")}`;

const DEFS = `<defs><radialGradient id="g0" cx=".35" cy=".3" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-opacity=".4"/></filter></defs>`;

/** A board's sizes and colours, and where each cell sits (cells are U units square). */
function measure(mod, game, ui) {
  const { cols, rows, style } = mod;
  const U = style === "boxes" ? 58 : 100;
  const look = game.look || {};
  const [dk, lt] = look.squares || ["#8a6a4b", "#e7d3b0"];
  const xy = (i) => [(i % cols) * U, Math.floor(i / cols) * U];
  return {
    cols, rows, style, kind: game.rules.module, U, W: cols * U, H: rows * U, pad: style === "boxes" ? 26 : 34,
    dk, lt, frame: look.frame || "#4b3626", acc: look.accent || "#e6a23c", colors: ui.colors, game,
    xy, cx: (i) => xy(i)[0] + U / 2, cy: (i) => xy(i)[1] + U / 2,
  };
}

function frameRects({ style, W, H, pad, frame, lt, dk }) {
  const out = `<rect x="${-pad}" y="${-pad}" width="${W + pad * 2}" height="${H + pad * 2}" rx="${style === "pits" ? 40 : 22}" fill="${frame}"/>`;
  const bg = { pits: lt, boxes: lt, points: dk }[style];
  if (!bg) return out;
  return out + `<rect x="${-pad / 2}" y="${-pad / 2}" width="${W + pad}" height="${H + pad}" rx="${style === "pits" ? 30 : 12}" fill="${bg}"/>`;
}

/** What stands for a piece of type `t`, drawn in a 100 x 100 cell. */
function shape(b, p, line) {
  if (PIECE[p.t]) return PIECE[p.t].replace(/class="cut"/g, `fill="none" stroke="${line}"`);
  if (p.t === "man" || p.t === "king") return `<circle cx="50" cy="50" r="37"/><circle cx="50" cy="50" r="26" fill="none" stroke="${line}" stroke-opacity=".5"/>${p.t === "king" ? `<path d="M34 58l-3-18 12 8 7-14 7 14 12-8-3 18z" fill="${line}" stroke="none"/>` : ""}`;
  if (p.t === "stone") return `<circle cx="50" cy="50" r="43"/><circle cx="50" cy="50" r="43" fill="url(#g0)" stroke="none"/>`;
  if (p.t === "disc") return `<circle cx="50" cy="50" r="${b.style === "squares" && b.kind === "reversi" ? 38 : 40}"/><circle cx="50" cy="50" r="30" fill="none" stroke="${line}" stroke-opacity=".35"/>`;
  if (p.t === "x") return `<path d="M24 24L76 76M76 24L24 76" fill="none" stroke="${b.colors[p.s]}" stroke-width="13" stroke-linecap="round" filter="none"/>`;
  if (p.t === "o") return `<circle cx="50" cy="50" r="27" fill="none" stroke="${b.colors[p.s]}" stroke-width="12"/>`;
  return "";
}

function piece(b, p, i, extra) {
  const [x, y] = b.xy(i);
  const col = b.colors[p.s], line = darker(col);
  return `<g transform="translate(${x} ${y})" fill="${col}" stroke="${line}" stroke-width="3" stroke-linejoin="round" filter="url(#sh)" class="pc ${extra}">${shape(b, p, line)}</g>`;
}

/** Ruled lines between squares; the thick ones of an ultimate board part its sub-boards. */
function ruled({ style, cols, rows, U, W, H, frame }) {
  const ultimate = style === "ultimate", thin = ultimate ? 1 : 1.8;
  const line = (d, k) => `<path d="${d}" stroke="${frame}" stroke-width="${ultimate && k % 3 === 0 ? 7 : thin * 2}" stroke-opacity="${ultimate && k % 3 !== 0 ? 0.4 : 0.8}"/>`;
  let s = "";
  for (let k = 0; k <= cols; k++) s += line(`M${k * U} 0V${H}`, k);
  for (let k = 0; k <= rows; k++) s += line(`M0 ${k * U}H${W}`, k);
  return s;
}

function squares(b, view) {
  const { style, kind, U, H, dk, lt, acc, xy } = b;
  let s = "";
  view.cells.forEach((c, i) => {
    const [x, y] = xy(i);
    s += `<rect x="${x}" y="${y}" width="${U}" height="${U}" fill="${c.c === 0 ? dk : lt}"${c.hl && style === "ultimate" ? ` fill-opacity=".92"` : ""}/>`;
    if (c.hl && style === "squares") s += `<rect x="${x + 5}" y="${y + 5}" width="${U - 10}" height="${U - 10}" rx="10" fill="none" stroke="#fff" stroke-width="5" stroke-opacity=".85"/>`;
    if (c.hl && style === "ultimate") s += `<rect x="${x + 4}" y="${y + 4}" width="${U - 8}" height="${U - 8}" fill="${acc}" fill-opacity=".28"/>`;
  });
  if (style === "ultimate" || kind === "mnk" || kind === "reversi") s += ruled(b);
  if (TEXT[kind]) for (let k = 0; k < 8; k++) s += `<text x="${k * U + 6}" y="${H + 24}" font-size="20" fill="#e9dcc0" opacity=".85" font-weight="700">${TEXT[kind][k]}</text><text x="-22" y="${k * U + 60}" font-size="20" fill="#e9dcc0" opacity=".85" font-weight="700">${8 - k}</text>`;
  return s;
}

function points({ kind, cols, rows, U, W, H, cx, cy }, view) {
  let s = `<g stroke="#2a1d12" stroke-width="3" stroke-linecap="round" opacity=".85">`;
  if (kind === "morris") for (const [a, b, c, d] of MORRIS) s += `<path d="M${a * U + U / 2} ${b * U + U / 2}L${c * U + U / 2} ${d * U + U / 2}"/>`;
  else {
    for (let k = 0; k < cols; k++) s += `<path d="M${k * U + U / 2} ${U / 2}V${H - U / 2}"/>`;
    for (let k = 0; k < rows; k++) s += `<path d="M${U / 2} ${k * U + U / 2}H${W - U / 2}"/>`;
  }
  s += "</g>";
  view.cells.forEach((c, i) => {
    if (c.k === "pt" && (kind === "morris" || c.hl)) s += `<circle cx="${cx(i)}" cy="${cy(i)}" r="${kind === "morris" ? 9 : 7}" fill="#2a1d12"/>`;
  });
  return s;
}

function pits({ U, cols, xy, cx, cy }, view) {
  let s = "";
  view.cells.forEach((c, i) => {
    if (c.k === "pit") s += `<circle cx="${cx(i)}" cy="${cy(i)}" r="42" fill="#000" fill-opacity=".34"/><circle cx="${cx(i)}" cy="${cy(i)}" r="42" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="3"/>`;
    if (c.k === "store") s += `<rect x="${xy(i)[0] + 8}" y="${c.o === 1 || i < cols ? 8 : 8}" width="${U - 16}" height="${2 * U - 16}" rx="44" fill="#000" fill-opacity=".34"/>`;
  });
  return s;
}

/** The ground of each style. */
const GROUND = { squares, ultimate: squares, points, pits };

/** Marks under the pieces: last move, check, the selected cell. */
function marks({ style, U, acc, xy, cx, cy }, view, ui) {
  let s = "";
  for (const c of view.last || []) if (c >= 0 && view.cells[c]) s += `<rect x="${xy(c)[0]}" y="${xy(c)[1]}" width="${U}" height="${U}" rx="${style === "points" ? U / 2 : 0}" fill="${acc}" fill-opacity=".3"/>`;
  if (view.check >= 0) s += `<circle cx="${cx(view.check)}" cy="${cy(view.check)}" r="46" fill="#ff4d4d" fill-opacity=".45"/>`;
  if (ui.sel >= 0) s += `<rect x="${xy(ui.sel)[0] + 3}" y="${xy(ui.sel)[1] + 3}" width="${U - 6}" height="${U - 6}" rx="${style === "points" ? U / 2 : 10}" fill="#fff" fill-opacity=".28" stroke="#fff" stroke-width="5"/>`;
  return s;
}

/** A dots-and-boxes edge, drawn or waiting. */
function edge({ U, colors, cx, cy }, c, i) {
  const horiz = c.k === "h";
  const [x, y] = [cx(i), cy(i)];
  const drawn = c.o !== undefined;
  return `<rect x="${horiz ? x - U : x - 5}" y="${horiz ? y - 5 : y - U}" width="${horiz ? 2 * U : 10}" height="${horiz ? 10 : 2 * U}" rx="5" fill="${drawn ? colors[c.o] : "#000"}" fill-opacity="${drawn ? 1 : 0.1}"${drawn ? "" : ` stroke="#000" stroke-opacity=".08"`}/>`;
}

function boxes(b, view) {
  const { U, colors, game, frame, xy, cx, cy } = b;
  let s = "";
  view.cells.forEach((c, i) => {
    if (c.k === "box" && c.o !== undefined) s += `<rect x="${xy(i)[0] - 2}" y="${xy(i)[1] - 2}" width="${U + 4}" height="${U + 4}" rx="8" fill="${colors[c.o]}" fill-opacity=".85"/><text x="${cx(i)}" y="${cy(i) + 9}" font-size="26" font-weight="800" text-anchor="middle" fill="${darker(colors[c.o])}">${esc((game.players.names?.[c.o] || "")[0] || c.o + 1)}</text>`;
    if (c.k === "h" || c.k === "v") s += edge(b, c, i);
    if (c.k === "dot") s += `<circle cx="${cx(i)}" cy="${cy(i)}" r="9" fill="${frame}"/>`;
  });
  return s;
}

/** The seeds in each pit and store, and their count. */
function seeds({ rows, cols, U, cx, cy }, view) {
  let s = "";
  view.cells.forEach((c, i) => {
    if (!(c.k === "pit" || c.k === "store")) return;
    const n = c.n || 0;
    const store = c.k === "store";
    const [x, y] = [cx(i), store ? (rows * U) / 2 : cy(i)];
    for (let j = 0; j < Math.min(n, 36); j++) {
      const a = j * 2.399, r = Math.sqrt((j + 0.5) / Math.min(n, 36)) * 30;
      s += `<circle cx="${x + Math.cos(a) * r}" cy="${y + Math.sin(a) * r * (store ? 2.7 : 1)}" r="${n > 20 ? 7 : 9}" fill="#efe3c8" stroke="#8a6a4b" stroke-width="1.500"/>`;
    }
    s += `<text x="${x}" y="${store ? y + 5 : cy(i) + (Math.floor(i / cols) === 1 ? 62 : -48)}" font-size="${store ? 38 : 22}" font-weight="800" text-anchor="middle" fill="#fff" fill-opacity="${store ? 0.9 : 0.75}" ${store ? 'stroke="#000" stroke-opacity=".4" stroke-width="3" paint-order="stroke"' : ""}>${n}</text>`;
  });
  return s;
}

/** Big marks over won sub-boards. */
function won({ U, colors }, view) {
  let s = "";
  view.boards?.forEach((w, b) => {
    if (w < 0) return;
    const [bx, by] = [(b % 3) * 3 * U, Math.floor(b / 3) * 3 * U];
    s += `<rect x="${bx}" y="${by}" width="${3 * U}" height="${3 * U}" fill="${w === 2 ? "#555" : colors[w]}" fill-opacity="${w === 2 ? 0.45 : 0.55}"/>`;
    if (w < 2) s += `<g transform="translate(${bx + U * 0.4} ${by + U * 0.4}) scale(2.2)" stroke="${darker(colors[w])}" fill="none" stroke-width="9" stroke-linecap="round" opacity=".9">${w === 0 ? '<path d="M18 18L82 82M82 18L18 82"/>' : '<circle cx="50" cy="50" r="30"/>'}</g>`;
  });
  return s;
}

/** Where the selected piece can go, and which pieces can move. */
function reach({ style, U, acc, cx, cy }, view, ui) {
  let s = "";
  for (const c of ui.origins) s += `<circle cx="${cx(c)}" cy="${cy(c)}" r="${U * 0.44}" fill="none" stroke="${acc}" stroke-width="3" stroke-opacity=".45" stroke-dasharray="6 7"/>`;
  for (const c of ui.targets) s += view.cells[c].p ? `<circle cx="${cx(c)}" cy="${cy(c)}" r="${U * 0.44}" fill="none" stroke="${acc}" stroke-width="6"/>` : `<circle cx="${cx(c)}" cy="${cy(c)}" r="${style === "boxes" ? 10 : 15}" fill="${acc}" fill-opacity=".9"/>`;
  return s;
}

const targets = ({ U, xy }, view) => view.cells.map((c, i) => (c.k === "hole" ? "" : `<rect class="hit" data-c="${i}" x="${xy(i)[0]}" y="${xy(i)[1]}" width="${U}" height="${U}" fill="transparent"/>`)).join("");

/** The 2D board as SVG for one module view. `ui`: { sel, targets, origins, colors, kind }. */
export function svgBoard(mod, view, game, ui) {
  const b = measure(mod, game, ui);
  const { style, W, H, pad } = b;
  let s = `<svg viewBox="${-pad} ${-pad} ${W + pad * 2} ${H + pad * 2}" role="group" aria-label="${esc(game.name)} board" xmlns="http://www.w3.org/2000/svg">`;
  s += DEFS + frameRects(b) + (GROUND[style]?.(b, view) ?? "") + marks(b, view, ui);
  if (style === "boxes") s += boxes(b, view);
  if (style === "pits") s += seeds(b, view);
  view.cells.forEach((c, i) => c.p && (s += piece(b, c.p, i, i === ui.sel ? "up" : "")));
  return s + won(b, view) + reach(b, view, ui) + targets(b, view) + "</svg>";
}

// ---------------------------------------------------------------- the AI worker
let worker;
const waiting = new Map();
let wid = 0;
/** The AI's move for a classic state: in a Web Worker (no network, the page stays smooth), or on this thread where workers aren't allowed. */
export function aiMove(state, level) {
  return new Promise((resolve) => {
    const direct = () => resolve(chooseMove(state, level));
    try {
      worker ??= (() => {
        const w = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" })));
        w.onmessage = (e) => {
          waiting.get(e.data.id)?.(e.data.move);
          waiting.delete(e.data.id);
        };
        w.onerror = () => {
          worker = null;
          for (const [id, f] of waiting) (f(null), waiting.delete(id));
        };
        return w;
      })();
      const id = ++wid;
      waiting.set(id, (m) => (m ? resolve(m) : direct()));
      worker.postMessage({ id, game: state.rs.game, n: state.n, seed: state.seed, moves: state.moves, level });
      window.__aiWorker = (window.__aiWorker || 0) + 1; // test hook: counts moves computed in the worker
    } catch {
      direct();
    }
  });
}
