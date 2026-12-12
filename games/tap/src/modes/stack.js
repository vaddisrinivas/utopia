// stack: a block slides back and forth over the tower; tap drops it. What overhangs is trimmed off and falls; a near-perfect drop keeps the full block (and, in a run, grows it back).
import { box, end, gain } from "../kit.js";

export const D = { w: 3, d: 3, h: 0.5, speed: 3.6, range: 3.4, tol: 0.14, grow: 0.3, growAfter: 4, axis: "alternate" };
const top = (m) => m.blocks[m.blocks.length - 1];

function spawn(S) {
  const m = S.m, t = top(m), n = m.blocks.length;
  m.axis = S.p.axis === "alternate" ? (n % 2 ? "z" : "x") : S.p.axis;
  m.pos = -S.p.range;
  m.dir = 1;
  m.w = t.w;
  m.d = t.d;
}
export function init(S) {
  S.m = { blocks: [{ x: 0, z: 0, w: S.p.w, d: S.p.d }], deb: [], run: 0, cam: 0 };
  spawn(S);
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  if (!S.over) {
    m.pos += m.dir * p.speed * S.k * dt;
    if (Math.abs(m.pos) > p.range) {
      m.pos = Math.sign(m.pos) * p.range;
      m.dir = -m.dir;
    }
  }
  for (const d of m.deb) {
    d.vy -= 26 * dt;
    d.y += d.vy * dt;
    d.x += d.vx * dt;
    d.z += d.vz * dt;
  }
  m.deb = m.deb.filter((d) => d.y > -14);
  m.cam += (m.blocks.length * p.h - m.cam) * Math.min(1, dt * 3);
}
export function press(S) {
  if (S.over || S.t < 0.25) return;
  const m = S.m, p = S.p, t = top(m), n = m.blocks.length, ax = m.axis, off = m.pos;
  const size = ax === "x" ? m.w : m.d;
  const ov = size - Math.abs(off);
  const y = n * p.h + p.h / 2;
  const cx = t.x + (ax === "x" ? off : 0), cz = t.z + (ax === "z" ? off : 0);
  const piece = (x, z, w, d, vx = 0, vz = 0) => ({ x, y, z, w, d, vx, vz, vy: 0, c: n });
  if (ov <= 0.03) {
    m.deb.push(piece(cx, cz, m.w, m.d));
    end(S, { x: cx, y, z: cz, c: n });
    return;
  }
  const perfect = Math.abs(off) <= p.tol;
  let nb;
  if (perfect) {
    m.run++;
    nb = { x: t.x, z: t.z, w: m.w, d: m.d };
    if (m.run >= p.growAfter) {
      nb.w = Math.min(p.w, nb.w + p.grow);
      nb.d = Math.min(p.d, nb.d + p.grow);
    }
  } else {
    m.run = 0;
    const s = Math.sign(off), cut = s * (size / 2 + Math.abs(off) / 2), mid = off / 2;
    if (ax === "x") {
      nb = { x: t.x + mid, z: t.z, w: ov, d: m.d };
      m.deb.push(piece(t.x + cut, cz, Math.abs(off), m.d, s * 1.5, 0));
    } else {
      nb = { x: t.x, z: t.z + mid, w: m.w, d: ov };
      m.deb.push(piece(cx, t.z + cut, m.w, Math.abs(off), 0, s * 1.5));
    }
  }
  m.blocks.push(nb);
  gain(S, perfect, { x: nb.x, y, z: nb.z, c: n });
  spawn(S);
}
export function view(S) {
  const m = S.m, p = S.p, n = m.blocks.length, items = [];
  items.push(box(0, -1.2, 0, 9, 2.4, 9, -2));
  for (let i = Math.max(0, n - 18); i < n; i++) {
    const b = m.blocks[i];
    items.push(box(b.x, i * p.h + p.h / 2, b.z, b.w, p.h, b.d, i, i === n - 1 ? 0.12 : 0));
  }
  const t = top(m);
  if (!S.over) {
    const cx = t.x + (m.axis === "x" ? m.pos : 0), cz = t.z + (m.axis === "z" ? m.pos : 0);
    items.push(box(cx, n * p.h + p.h / 2, cz, m.w, p.h, m.d, n, 0.3));
  }
  for (const d of m.deb) items.push(box(d.x, d.y, d.z, d.w, p.h, d.d, d.c, 0, Math.max(0.15, 1 + d.y / 12)));
  return { items, cam: { t: [0, m.cam - 2.2, 0], dir: [0.58, 0.46, 0.68], w: 10, h: 12.5 }, p2: [-0.5, 1, -0.38] };
}
