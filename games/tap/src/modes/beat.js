// beat: tiles fall down lanes to a tempo; tap a lane as a tile crosses the line. A tap with no tile, or a tile that gets by, costs a life.
import { box, clamp, emit, gain, hurt, rnd } from "../kit.js";

export const D = { lanes: 4, bpm: 96, density: 0.6, laneW: 1.5, rowH: 2.4, ahead: 7, good: 0.34, perfect: 0.14, step: 0.5, strict: true, chords: 0.12 };
export const laneX = (S, i) => (i - (S.p.lanes - 1) / 2) * S.p.laneW;

export function init(S) {
  S.m = { b: -1, gen: 1.5, notes: [], lit: Array(S.p.lanes).fill(0), whole: -1 };
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  if (!S.over) {
    m.b += dt * (p.bpm / 60) * S.k;
    if (Math.floor(m.b) > m.whole) {
      m.whole = Math.floor(m.b);
      emit(S, "beat", { n: m.whole });
    }
    while (m.gen < m.b + p.ahead) {
      m.gen += p.step;
      if (rnd(S) < p.density) {
        const l = Math.floor(rnd(S) * p.lanes);
        m.notes.push({ b: m.gen, l, st: 0 });
        if (rnd(S) < p.chords && S.score > 12) m.notes.push({ b: m.gen, l: (l + 1 + Math.floor(rnd(S) * (p.lanes - 1))) % p.lanes, st: 0 });
      }
    }
    for (const n of m.notes) {
      if (n.st === 0 && n.b < m.b - p.good) {
        n.st = 2;
        hurt(S, { x: laneX(S, n.l), y: 0.3, z: 0.6, c: -3 });
      }
    }
  }
  m.notes = m.notes.filter((n) => n.b > m.b - 2.5);
  for (let i = 0; i < m.lit.length; i++) m.lit[i] = Math.max(0, m.lit[i] - dt * 4);
}
export function press(S, lane) {
  const m = S.m, p = S.p;
  if (S.over) return;
  const l = clamp(lane | 0, 0, p.lanes - 1);
  let best = null;
  for (const n of m.notes) if (n.l === l && n.st === 0 && Math.abs(n.b - m.b) <= p.good && (!best || n.b < best.b)) best = n;
  m.lit[l] = 1;
  if (best) {
    best.st = 1;
    gain(S, Math.abs(best.b - m.b) <= p.perfect, { x: laneX(S, l), y: 0.3, z: 0, c: l, lane: l });
  } else if (p.strict && m.b > 1.2) hurt(S, { x: laneX(S, l), y: 0.3, z: 0, c: -3 });
}
export function view(S) {
  const m = S.m, p = S.p, L = p.lanes, items = [], W = L * p.laneW;
  for (let i = 0; i < L; i++) {
    const x = laneX(S, i);
    items.push(box(x, -0.2, -15, p.laneW * 0.94, 0.3, 38, -2));
    if (m.lit[i] > 0.02) items.push(box(x, -0.02, -3.2, p.laneW * 0.94, 0.06, 7, i, m.lit[i] * 0.9, m.lit[i] * 0.55));
  }
  items.push(box(0, 0.02, 0, W, 0.16, 0.3, -4, 0.7));
  for (const n of m.notes) {
    const z = -(n.b - m.b) * p.rowH;
    if (z < -(p.ahead + 2) * p.rowH) continue;
    if (n.st === 1) continue;
    if (n.st === 2) items.push(box(laneX(S, n.l), 0.2, z, p.laneW * 0.86, 0.3, 1.1, -5, 0, 0.55));
    else items.push(box(laneX(S, n.l), 0.2, z, p.laneW * 0.86, 0.38, 1.1, n.l, 0.25));
  }
  return { items, cam: { t: [0, 0, -4.6], dir: [0, 0.62, 0.78], w: W + 1.2, h: 15.5 }, p2: [0, 0.5, -0.5], fog: [14, 46] };
}
