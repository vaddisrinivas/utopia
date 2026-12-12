// lanes: a runner on a few lanes; tap a lane to step into it. Blocks come down the lanes (always one lane open); dodge them, grab the glints.
import { ball, box, clamp, gain, hurt, pick, rnd } from "../kit.js";

export const D = { lanes: 3, laneW: 1.9, speed: 11, spacing: 9.5, ahead: 44, blocks: 1 };
export const laneX = (S, i) => (i - (S.p.lanes - 1) / 2) * S.p.laneW;

function row(S, z) {
  const L = S.p.lanes, free = pick(S, L), blocked = Array(L).fill(false);
  const n = Math.min(L - 1, S.p.blocks + (S.score > 12 && rnd(S) < 0.5 ? 1 : 0));
  for (let i = 0, c = 0; c < n && i < 30; i++) {
    const l = pick(S, L);
    if (l !== free && !blocked[l]) (blocked[l] = true), c++;
  }
  return { z, blocked, coin: rnd(S) < 0.65 ? free : -1, st: 0 };
}
export function init(S) {
  S.m = { x: 0, lane: (S.p.lanes - 1) >> 1, rows: [row(S, -S.p.ahead + 16)], scroll: 0 };
  S.m.x = laneX(S, S.m.lane);
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  m.x += (laneX(S, m.lane) - m.x) * Math.min(1, dt * 16);
  if (S.over) return;
  const dz = p.speed * S.k * dt;
  m.scroll += dz;
  for (const r of m.rows) r.z += dz;
  const first = m.rows[0], last = m.rows[m.rows.length - 1];
  if (last.z > -p.ahead + p.spacing) m.rows.push(row(S, -p.ahead));
  for (const r of m.rows) {
    if (r.st === 0 && r.z > -0.7) {
      r.st = 1;
      for (let i = 0; i < p.lanes; i++) {
        if (r.blocked[i] && Math.abs(laneX(S, i) - m.x) < p.laneW * 0.45) {
          hurt(S, { x: laneX(S, i), y: 0.6, z: 0, c: -3 });
          r.st = 3;
        }
      }
      if (r.coin >= 0 && Math.abs(laneX(S, r.coin) - m.x) < p.laneW * 0.55) {
        r.coin = -1;
        gain(S, true, { x: m.x, y: 0.9, z: 0, c: -1 });
      }
    }
    if (r.st === 1 && r.z > 1.2) {
      r.st = 2;
      gain(S, false, { x: m.x, y: 0.6, z: 0, c: 0 });
    }
  }
  if (first.z > 8) m.rows.shift();
}
export function press(S, lane) {
  if (!S.over) S.m.lane = clamp(lane | 0, 0, S.p.lanes - 1);
}
export function view(S) {
  const m = S.m, p = S.p, L = p.lanes, items = [], W = L * p.laneW;
  for (let i = 0; i < L; i++) items.push(box(laneX(S, i), -0.2, -18, p.laneW * 0.95, 0.3, 64, -2));
  for (let j = 0; j < 12; j++) {
    const z = ((j * 6 + m.scroll) % 72) - 52;
    for (const sx of [-1, 1]) items.push(box(sx * (W / 2 + 0.55), 0.7, z, 0.5, 1.4, 0.5, -5), box(sx * (W / 2 + 0.55), 1.5, z, 0.7, 0.2, 0.7, j % 3 + 1, 0.4));
    for (let i = 1; i < L; i++) items.push(box((i - L / 2) * p.laneW, -0.03, z + 1.5, 0.08, 0.04, 1.6, -4, 0, 0.5));
  }
  for (const r of m.rows) {
    if (r.z > 5) continue;
    r.blocked.forEach((b, i) => {
      if (!b || r.st === 3) return;
      items.push(box(laneX(S, i), 0.65, r.z, p.laneW * 0.76, 1.3, 1.1, -3, 0.1), box(laneX(S, i), 1.35, r.z, p.laneW * 0.76, 0.14, 1.1, -4, 0.5));
    });
    if (r.coin >= 0) items.push(ball(laneX(S, r.coin), 0.95 + Math.sin(S.t * 5 + r.z) * 0.12, r.z, 0.3, -1, 0.7));
  }
  const bob = S.started && !S.over ? Math.abs(Math.sin(S.t * 13)) * 0.16 : 0, blink = S.inv > 0 && Math.floor(S.t * 14) % 2 ? 0.4 : 1;
  items.push(box(m.x, 0.5 + bob, 0, 0.8, 0.7, 1.3, 0, 0.1, blink), ball(m.x, 1.0 + bob, -0.45, 0.4, 0, 0.1, blink));
  items.push(box(m.x - 0.22, 1.42 + bob, -0.45, 0.14, 0.3, 0.14, -1, 0.3, blink), box(m.x + 0.22, 1.42 + bob, -0.45, 0.14, 0.3, 0.14, -1, 0.3, blink));
  items.push(box(m.x, 0.04, 0.1, 1.0, 0.04, 1.5, -5, 0, 0.35));
  return { items, cam: { t: [0, 0.8, -3.6], dir: [0, 0.46, 0.9], w: W + 2.6, h: 15 }, p2: [0, 0.7, -0.36], fog: [14, 44] };
}
