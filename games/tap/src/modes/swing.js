// swing: hold to hang on a hook and swing like a pendulum; let go to fly. Hold again near the next hook to catch it. Fall below the line and it is over.
import { ball, between, box, gain, hurt, line, ring } from "../kit.js";

export const D = { g: 24, reach: 4.4, ay: 4.4, floor: -4.4, dx: [5, 7], dy: [-0.7, 0.8], rope: 3.4, drive: 2.4, drag: 0.04, start: 0.9 };

function anchor(S, prev) {
  const p = S.p, f = 0.9 + (S.k - 1) * 0.35;
  return { x: prev.x + between(S, p.dx[0], p.dx[1]) * f, y: Math.max(p.ay - 1.2, Math.min(p.ay + 0.9, prev.y + between(S, p.dy[0], p.dy[1]))) };
}
function hang(S, j, ph) {
  const m = S.m, a = m.an[j];
  m.at = j;
  m.last = j;
  m.L = S.p.rope;
  m.ph = ph;
  m.om = 0;
  m.x = a.x + m.L * Math.sin(ph);
  m.y = a.y - m.L * Math.cos(ph);
}
export function init(S) {
  const a0 = { x: 0, y: S.p.ay };
  S.m = { an: [a0], at: 0, last: 0, best: 0, L: 3.4, ph: 0, om: 0, x: 0, y: 0, vx: 0, vy: 0, grace: 0, cam: 0 };
  for (let i = 0; i < 9; i++) S.m.an.push(anchor(S, S.m.an[i]));
  hang(S, 0, S.p.start);
  S.m.cam = S.m.x;
}
function grab(S, j) {
  const m = S.m, a = m.an[j], dx = m.x - a.x, dy = m.y - a.y;
  m.L = Math.max(2.2, Math.hypot(dx, dy));
  m.ph = Math.atan2(dx, -dy);
  m.om = (m.vx * Math.cos(m.ph) + m.vy * Math.sin(m.ph)) / m.L;
  m.at = j;
  m.last = j;
  if (j > m.best) {
    m.best = j;
    gain(S, Math.hypot(dx, dy) < S.p.reach * 0.6, { x: a.x, y: a.y, z: 0, c: j });
  }
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  m.cam += (m.x + 3.2 - m.cam) * Math.min(1, dt * 4);
  if (S.over) {
    if (m.at < 0 && m.y > p.floor - 2) {
      m.vy -= p.g * dt;
      m.y += m.vy * dt;
    }
    return;
  }
  m.grace = Math.max(0, m.grace - dt);
  while (m.an.length < m.best + 10) m.an.push(anchor(S, m.an[m.an.length - 1]));
  if (m.at >= 0) {
    if (!S.held && m.grace <= 0) {
      m.vx = m.om * m.L * Math.cos(m.ph);
      m.vy = m.om * m.L * Math.sin(m.ph);
      m.at = -1;
    } else {
      const a = m.an[m.at];
      m.om += -(p.g / m.L) * Math.sin(m.ph) * dt;
      m.om += Math.sign(m.om || 1) * p.drive * dt;
      m.om *= 1 - p.drag * dt;
      m.ph += m.om * dt;
      m.x = a.x + m.L * Math.sin(m.ph);
      m.y = a.y - m.L * Math.cos(m.ph);
      m.vx = m.om * m.L * Math.cos(m.ph);
      m.vy = m.om * m.L * Math.sin(m.ph);
      return;
    }
  }
  m.vy -= p.g * dt;
  m.x += m.vx * dt;
  m.y += m.vy * dt;
  if (S.held) {
    let j = -1, d = p.reach;
    for (let i = Math.max(0, m.last - 1); i < m.an.length; i++) {
      const q = Math.hypot(m.an[i].x - m.x, m.an[i].y - m.y);
      if (i !== m.last && q < d && m.an[i].x > m.x - 1.2) (d = q), (j = i);
    }
    if (j >= 0) return grab(S, j);
  }
  if (m.y < p.floor) {
    if (hurt(S, { x: m.x, y: p.floor, z: 0, c: -3 })) {
      hang(S, m.last, 0.5);
      m.grace = 0.8;
    }
  }
}
export function press() {}
export function view(S) {
  const m = S.m, p = S.p, items = [];
  for (let i = 0; i < 8; i++) {
    const x = Math.floor(m.cam / 14) * 14 + i * 7 - 21 + ((i * 29) % 5);
    items.push(box(x, -1 + ((i * 13) % 4), -6, 1.1, 5 + ((i * 7) % 4), 1.1, -5, 0, 0.5));
  }
  items.push(box(m.cam, p.floor - 1.3, 0, 40, 2.4, 7, -3, 0.25));
  items.push(box(m.cam, p.floor - 0.12, 3.1, 40, 0.1, 0.3, -3, 0.8));
  for (let i = Math.max(0, m.last - 2); i < m.an.length; i++) {
    const a = m.an[i];
    if (a.x > m.cam + 12 || a.x < m.cam - 10) continue;
    const next = i === m.best + 1 && m.at >= 0;
    items.push(line(a.x, a.y + 0.55, 0, a.x, a.y + 3.5, 0, 0.05, -5), ball(a.x, a.y, 0, 0.3, next ? -1 : 1, next ? 0.9 : 0.35), box(a.x, a.y + 0.42, 0, 0.14, 0.3, 0.14, -4, 0.2));
    if (m.at < 0 && S.held && Math.hypot(a.x - m.x, a.y - m.y) < p.reach * 1.5 && i !== m.last) items.push(ring(a.x, a.y, 0, p.reach, 0.03, -1, "z", 0.6, 0.35));
  }
  if (m.at >= 0) items.push(line(m.an[m.at].x, m.an[m.at].y, 0, m.x, m.y, 0, 0.05, -4, 0.2));
  const blink = S.inv > 0 && Math.floor(S.t * 14) % 2 ? 0.4 : 1;
  items.push(ball(m.x, m.y, 0, 0.42, 0, 0.3, blink), ball(m.x + 0.14, m.y + 0.1, 0.32, 0.09, -5, 0, blink));
  return { items, cam: { t: [m.cam, 0.2, 0], dir: [0, 0.06, 1], w: 14, h: 11 }, p2: [-0.12, 1, -0.1] };
}
