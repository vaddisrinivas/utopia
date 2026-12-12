// flap: gravity pulls the flyer down; each tap gives it an upward impulse. Pass through the gaps in the pillars.
import { ball, box, between, clamp, gain, hurt, line } from "../kit.js";

export const D = { gravity: 26, impulse: 8.4, speed: 4.6, gap: 3.4, spacing: 7.2, vary: 2.3, r: 0.45, ceil: 5.4, floor: -4.6, first: 9, half: 0.85 };

function pillar(S, x, prev) {
  const p = S.p, lo = p.floor + 1.4 + p.gap / 2, hi = p.ceil - 1 - p.gap / 2;
  return { x, gy: clamp((prev ?? 0) + between(S, -p.vary, p.vary), lo, hi), done: false };
}
export function init(S) {
  S.m = { y: 0, vy: 0, pil: [pillar(S, S.p.first, 0)], trail: [], scroll: 0, tt: 0 };
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  if (!S.started) return;
  m.tt += dt;
  if (m.tt > 0.04) {
    m.tt = 0;
    m.trail.unshift(m.y);
    m.trail.length = Math.min(m.trail.length, 8);
  }
  if (S.over) {
    if (m.y - p.r > p.floor) {
      m.vy -= p.gravity * dt;
      m.y += m.vy * dt;
    }
    return;
  }
  m.vy -= p.gravity * dt;
  m.y += m.vy * dt;
  const dx = p.speed * S.k * dt;
  m.scroll += dx;
  for (const q of m.pil) q.x -= dx;
  const last = m.pil[m.pil.length - 1];
  if (last.x < p.first + 6) m.pil.push(pillar(S, last.x + p.spacing, last.gy));
  m.pil = m.pil.filter((q) => q.x > -8);
  if (m.y > p.ceil) {
    m.y = p.ceil;
    m.vy = Math.min(m.vy, 0);
  }
  if (m.y - p.r < p.floor) {
    m.y = p.floor + p.r;
    m.vy = p.impulse * 0.9;
    hurt(S, { x: 0, y: m.y, z: 0, c: -3 });
  }
  for (const q of m.pil) {
    if (Math.abs(q.x) < p.half + p.r * 0.7 && (m.y - p.r * 0.8 < q.gy - p.gap / 2 || m.y + p.r * 0.8 > q.gy + p.gap / 2)) {
      if (hurt(S, { x: 0, y: m.y, z: 0, c: -3 })) m.vy = p.impulse * 0.6;
    }
    if (!q.done && q.x < -p.half - p.r) {
      q.done = true;
      gain(S, Math.abs(m.y - q.gy) < p.gap * 0.16, { x: 0, y: q.gy, z: 0, c: 0 });
    }
  }
}
export function press(S) {
  if (!S.over) S.m.vy = S.p.impulse;
}
export function view(S) {
  const m = S.m, p = S.p, items = [];
  for (let i = 0; i < 6; i++) {
    const cx = ((((i * 9.1 - m.scroll * 0.25) % 40) + 40) % 40) - 14;
    items.push(box(cx, 2.4 + ((i * 37) % 5) * 0.9, -5, 4.2 + (i % 3), 0.9, 1.4, -4, 0, 0.35));
  }
  items.push(box(4, p.floor - 1.1, 0, 40, 2.2, 6, -2));
  for (let i = 0; i < 9; i++) items.push(box((((i * 2.6 - m.scroll) % 23.4) + 23.4) % 23.4 - 8, p.floor + 0.04, 2.9, 1.1, 0.08, 0.2, -5, 0, 0.5));
  for (const q of m.pil) {
    if (q.x > 14 || q.x < -6) continue;
    const lo = q.gy - p.gap / 2, hi = q.gy + p.gap / 2, bh = lo - p.floor, th = p.ceil + 3 - hi;
    items.push(box(q.x, p.floor + bh / 2, 0, 1.3, bh, 1.3, 1), box(q.x, lo - 0.22, 0, 1.9, 0.44, 1.9, 2, 0.1));
    items.push(box(q.x, hi + th / 2, 0, 1.3, th, 1.3, 1), box(q.x, hi + 0.22, 0, 1.9, 0.44, 1.9, 2, 0.1));
  }
  m.trail.forEach((ty, i) => items.push(ball(-0.55 - i * 0.55, ty - 0.12 * i, 0, 0.3 - i * 0.025, 0, 0.3, 0.7 - i * 0.07)));
  let prev = [0, m.y, 0];
  for (let i = 0; i < 5; i++) {
    const nx = -0.5 - i * 0.55, ny = (m.trail[i] ?? m.y) - 0.5 - i * 0.28 + Math.sin(S.t * 9 + i) * 0.15;
    items.push(line(prev[0], prev[1], 0, nx, ny, 0, 0.05, -4, 0, 0.8));
    prev = [nx, ny, 0];
  }
  items.push(ball(0, m.y, 0, p.r, 0, 0.35), ball(0.18, m.y + 0.12, 0.34, 0.1, -5), ball(0.2, m.y + 0.14, 0.43, 0.04, -4));
  items.push(box(0.46, m.y - 0.04, 0, 0.26, 0.14, 0.14, -1, 0.3));
  return { items, cam: { t: [3.2, 0, 0], dir: [0.16, 0.1, 1], w: 13, h: 11.4 }, p2: [-0.2, 1, -0.12] };
}
