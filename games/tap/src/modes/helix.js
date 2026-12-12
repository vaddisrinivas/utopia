// helix: a ball bounces down a spinning tower of rings. Each ring has a gap and, deeper down, hazard segments. A tap reverses the spin: line a gap up under the ball.
import { arc, ball, between, emit, gain, hurt, pick, rnd } from "../kit.js";

export const D = { segs: 12, gap: 2, haz: 3, spacing: 2.6, r0: 0.95, r1: 2.3, h: 0.34, spin: 1.7, bounce: 9.6, g: 32, rb: 0.32, eps: 0.19 };
const TAU = Math.PI * 2;
const mod = (a) => ((a % TAU) + TAU) % TAU;

function level(S, k) {
  const p = S.p, kinds = Array(p.segs).fill(0); // 0 solid, 1 gap, 2 hazard
  const s = k === 0 ? p.segs / 2 : pick(S, p.segs);
  for (let j = 0; j < p.gap; j++) kinds[(s + j) % p.segs] = 1;
  const want = k < 2 ? 0 : Math.min(p.haz, 1 + Math.floor((k - 2) / 3));
  for (let tries = 0, n = 0; n < want && tries < 40; tries++) {
    const i = pick(S, p.segs);
    if (kinds[i] === 0 && kinds[(i + 1) % p.segs] !== 1 && kinds[(i + p.segs - 1) % p.segs] !== 1) (kinds[i] = 2), n++;
  }
  return { y: -k * p.spacing, kinds, k };
}
export function init(S) {
  const p = S.p;
  S.m = { th: 0, w: 0, dir: 1, y: p.rb + 1.2, vy: 0, k: 0, lv: [], cam: 1, chain: 0 };
  for (let k = 0; k < 9; k++) S.m.lv.push(level(S, k));
}
const under = (S, L, a) => L.kinds[Math.floor(mod(a) / (TAU / S.p.segs)) % S.p.segs];
export function step(S, dt) {
  const m = S.m, p = S.p;
  m.cam += (m.y - 1 - m.cam) * Math.min(1, dt * 5);
  if (S.over) return;
  m.w += (m.dir * p.spin * S.k - m.w) * Math.min(1, dt * 14);
  m.th += m.w * dt;
  const prev = m.y - p.rb;
  m.vy -= p.g * dt;
  m.y += m.vy * dt;
  const L = m.lv.find((q) => q.k === m.k);
  if (m.vy < 0 && prev >= L.y && m.y - p.rb < L.y) {
    const a = -m.th, zc = (p.r0 + p.r1) / 2, kinds = [under(S, L, a - p.eps), under(S, L, a + p.eps)];
    if (kinds[0] === 1 && kinds[1] === 1) {
      m.chain++;
      m.k++;
      gain(S, m.chain >= 2, { x: 0, y: L.y, z: zc, c: m.k });
      while (m.lv.length < m.k + 9) m.lv.push(level(S, m.lv[m.lv.length - 1].k + 1));
      m.lv = m.lv.filter((q) => q.y > m.y - 24 && q.k >= m.k - 2);
    } else {
      m.chain = 0;
      m.y = L.y + p.rb;
      m.vy = p.bounce;
      emit(S, "bounce", { x: 0, y: L.y, z: zc });
      if (kinds.includes(2)) hurt(S, { x: 0, y: L.y + 0.3, z: zc, c: -3 });
    }
  }
}
export function press(S) {
  if (!S.over) S.m.dir = -S.m.dir;
}
export function view(S) {
  const m = S.m, p = S.p, items = [], da = (Math.PI * 2) / p.segs, zc = (p.r0 + p.r1) / 2;
  items.push(arc(0, m.cam - 14, 0, 0, p.r0 - 0.03, 0, Math.PI * 2, 24, -5));
  for (const L of m.lv) {
    if (L.y > m.y + 1.4 || L.y < m.cam - 11) continue;
    L.kinds.forEach((kind, i) => kind !== 1 && items.push(arc(0, L.y - p.h, 0, p.r0, p.r1, m.th + i * da + 0.015, da - 0.03, p.h, kind === 2 ? -3 : L.k, kind === 2 ? 0.45 : 0)));
  }
  items.push(ball(0, m.y, zc, p.rb, -4, 0.35));
  return { items, cam: { t: [0, m.cam, 0.6], dir: [0, 0.32, 1], w: 7.4, h: 11 }, p2: [-0.1, 1, -0.28] };
}
