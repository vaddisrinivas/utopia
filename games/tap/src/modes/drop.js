// drop: a ball bounces on the floor under gravity while hoops slide toward it. Hold to dive (heavier gravity, a bigger rebound) and thread each hoop.
import { ball, between, box, clamp, emit, gain, hurt, line, ring } from "../kit.js";

export const D = { g: 24, bounce: 11.6, rest: 0.9, dive: 3.2, maxV: 15, speed: 5.2, spacing: 7.4, rr: 1.25, rb: 0.36, hmin: 1, hmax: 2.9, first: 8 };

export function init(S) {
  S.m = { y: S.p.rb, vy: S.p.bounce, h: [], hoops: [{ x: S.p.first, cy: 1.8, st: 0 }], scroll: 0, tt: 0 };
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  m.tt += dt;
  if (m.tt > 0.04) {
    m.tt = 0;
    m.h.unshift(m.y);
    m.h.length = Math.min(m.h.length, 7);
  }
  if (S.over) return;
  m.vy -= p.g * (S.held ? p.dive : 1) * dt;
  m.y += m.vy * dt;
  if (m.y - p.rb < 0) {
    m.y = p.rb;
    if (m.vy < 0) {
      m.vy = clamp(Math.max(p.bounce, -m.vy * p.rest), 0, p.maxV);
      emit(S, "bounce", { x: 0, y: 0, z: 0, c: -4 });
    }
  }
  const dx = p.speed * S.k * dt;
  m.scroll += dx;
  for (const h of m.hoops) {
    h.x -= dx;
    if (h.st === 0 && h.x <= 0) {
      const off = Math.abs(m.y - h.cy);
      if (off <= p.rr - p.rb * 0.7) {
        h.st = 1;
        gain(S, off < p.rr * 0.3, { x: 0, y: h.cy, z: 0, c: 1 });
      } else {
        h.st = 2;
        hurt(S, { x: 0, y: h.cy, z: 0, c: -3 });
      }
    }
  }
  const last = m.hoops[m.hoops.length - 1];
  if (last.x < p.first + 6) m.hoops.push({ x: last.x + p.spacing, cy: between(S, p.hmin, p.hmax), st: 0 });
  m.hoops = m.hoops.filter((h) => h.x > -6);
}
export function press() {}
export function view(S) {
  const m = S.m, p = S.p, items = [];
  items.push(box(4, -0.75, 0, 40, 1.5, 7, -2));
  for (let i = 0; i < 12; i++) items.push(box((((i * 2.2 - m.scroll) % 26.4) + 26.4) % 26.4 - 9, 0.03, 3.1, 1, 0.06, 0.2, -4, 0, 0.45));
  for (let i = 0; i < 5; i++) items.push(box((((i * 7.7 - m.scroll * 0.3) % 38.5) + 38.5) % 38.5 - 12, 3.6 + (i % 3), -5, 3.4, 0.7, 1.2, -4, 0, 0.3));
  for (const h of m.hoops) {
    if (h.x > 14 || h.x < -5) continue;
    const c = h.st === 2 ? -3 : h.st === 1 ? -4 : 2;
    items.push(ring(h.x, h.cy, 0, p.rr, 0.15, c, "x", h.st === 1 ? 0.9 : 0.35), line(h.x, 0, 0, h.x, h.cy - p.rr, 0, 0.05, -5));
  }
  const ys = Math.max(0.2, 1 - m.y / 7);
  items.push(box(0, 0.02, 0, 1.5 * ys, 0.04, 0.9 * ys, -5, 0, 0.5));
  m.h.forEach((hy, i) => items.push(ball(-0.5 - i * 0.55, hy, 0, 0.3 - i * 0.03, 0, 0.3, 0.6 - i * 0.08)));
  const sq = 1 + clamp(Math.abs(m.vy) / 40, 0, 0.25) * (m.y < p.rb + 0.3 ? -1 : 0.6);
  items.push(ball(0, m.y, 0, p.rb * sq, 0, 0.3), ball(0.12, m.y + 0.12, 0.3, 0.08, -4, 0.5));
  return { items, cam: { t: [3.2, 1.9, 0], dir: [0.3, 0.12, 1], w: 15, h: 8.6 }, p2: [-0.32, 1, -0.12] };
}
