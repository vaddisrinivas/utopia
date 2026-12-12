// gate: you fly down a tunnel; a tap changes your colour. A gate lets you through only when its colour is yours.
import { ball, box, gain, hurt, line, pick, ring, rnd } from "../kit.js";

export const D = { colors: 3, speed: 13, gap: 14, r: 1.6, ahead: 50 };

function spawn(S, z, prev) {
  let c = pick(S, S.p.colors);
  if (c === prev && rnd(S) < 0.5) c = (c + 1 + pick(S, S.p.colors - 1)) % S.p.colors;
  return { z, c, st: 0 };
}
export function init(S) {
  S.m = { c: 0, gates: [spawn(S, -S.p.ahead + 14, 0)], scroll: 0, pulse: 0 };
  if (S.m.gates[0].c === 0) S.m.gates[0].c = 1;
}
export function step(S, dt) {
  const m = S.m, p = S.p;
  m.pulse = Math.max(0, m.pulse - dt * 4);
  if (S.over) return;
  const dz = p.speed * S.k * dt;
  m.scroll += dz;
  for (const g of m.gates) g.z += dz;
  const last = m.gates[m.gates.length - 1];
  if (last.z > -p.ahead + p.gap) m.gates.push(spawn(S, -p.ahead, last.c));
  for (const g of m.gates) {
    if (g.st === 0 && g.z >= 0) {
      if (g.c === m.c) {
        g.st = 1;
        gain(S, m.pulse > 0.2 || g.c !== m.prev, { x: 0, y: 0, z: 0, c: g.c });
      } else {
        g.st = 2;
        hurt(S, { x: 0, y: 0, z: 0, c: g.c });
      }
      m.prev = g.c;
    }
  }
  m.gates = m.gates.filter((g) => g.z < 7);
}
export function press(S) {
  if (S.over) return;
  S.m.c = (S.m.c + 1) % S.p.colors;
  S.m.pulse = 1;
}
export function view(S) {
  const m = S.m, p = S.p, items = [];
  items.push(box(0, -2.1, -20, 9, 0.3, 80, -2));
  for (let j = 0; j < 14; j++) {
    const z = ((j * 5 + m.scroll) % 70) - 56;
    for (const sx of [-1, 1]) items.push(box(sx * 4.4, -0.4, z, 0.3, 3.4, 0.5, -5, 0, 0.8), box(sx * 4.4, 1.4, z, 0.36, 0.3, 0.56, j % S.p.colors, 0.5));
    items.push(box(0, -1.94, z + 2.5, 1.4, 0.04, 1, -4, 0, 0.4));
  }
  for (const g of m.gates) {
    if (g.z > 5) continue;
    if (g.st === 2) {
      items.push(ring(0, 0, g.z, p.r * (1 + g.z * 0.05), 0.2, -3, "z", 0.5, 0.5));
      continue;
    }
    const glow = g.st === 1 ? 0.2 : 0.55;
    items.push(ring(0, 0, g.z, p.r, 0.24, g.c, "z", glow), ring(0, 0, g.z, p.r * 0.72, 0.06, g.c, "z", 0.8, 0.5));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + g.z * 0.05;
      items.push(line(Math.cos(a) * p.r * 0.76, Math.sin(a) * p.r * 0.76, g.z, Math.cos(a) * p.r, Math.sin(a) * p.r, g.z, 0.04, g.c, 0.7, 0.8));
    }
  }
  items.push(ring(0, 0, 0, 0.78 + m.pulse * 0.25, 0.05, m.c, "z", 1, 0.8), ball(0, 0, 0, 0.5, m.c, 0.6 + m.pulse * 0.4));
  return { items, cam: { t: [0, 0.1, -6], dir: [0, 0.12, 1], w: 8.4, h: 10.5 }, p2: [0, 0.9, -0.3], fog: [16, 52] };
}
