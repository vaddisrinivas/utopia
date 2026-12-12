// Juice that is not game state: sparks, a screen shake and a slow-motion kick. They become ordinary items, so 2D, 3D and AR show the same sparks.
import { ball } from "./kit.js";

export function makeFx() {
  let ps = [], seed = 7;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const fx = {
    shake: 0,
    /** A burst of `n` sparks at a point, in colour `c`. */
    burst(x, y, z, c, n = 10, speed = 3.4, up = 1.2) {
      for (let i = 0; i < n; i++) {
        const a = r() * 6.283, b = (r() - 0.35) * 2.2, s = speed * (0.4 + r() * 0.8);
        ps.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(b) * s + up, vz: Math.sin(a) * s * 0.6, life: 0.55 + r() * 0.4, age: 0, r: 0.05 + r() * 0.07, c });
      }
      if (ps.length > 140) ps = ps.slice(-140);
    },
    tick(dt) {
      fx.shake = Math.max(0, fx.shake - dt * 2.2);
      for (const p of ps) {
        p.age += dt;
        p.vy -= 9 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
      ps = ps.filter((p) => p.age < p.life);
    },
    items: () => ps.map((p) => ({ ...ball(p.x, p.y, p.z, p.r * (1 - p.age / p.life * 0.6), p.c, 1, 1 - (p.age / p.life) ** 2), n: 1 })),
    clear() {
      ps = [];
      fx.shake = 0;
    },
  };
  return fx;
}
