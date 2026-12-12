// Players for the tests and the browser check: a bot looks at the sim state and returns what a finger would do this tick:
// [["press", lane?], ["release"]]. The good bots play each mode well (so a game is shown to be winnable); `fail` bots lose on purpose.
import { create, press, release, step, STEP } from "../src/sim.js";

const clone = (S) => structuredClone(S);

const stack = (S) => {
  const m = S.m;
  return Math.abs(m.pos) <= S.p.tol * 0.7 && S.t > 0.3 ? [["press"]] : [];
};
const beat = (S) => {
  const out = [];
  for (const n of S.m.notes) if (n.st === 0 && Math.abs(n.b - S.m.b) <= 0.05) out.push(["press", n.l]);
  return out.length || S.started ? out : [["press", 0]];
};
const flap = (S) => {
  const m = S.m, q = m.pil.find((p) => p.x > -S.p.half - S.p.r) ?? { gy: 0 };
  return m.y < q.gy - 0.55 && m.vy <= 0.5 ? [["press"]] : [];
};
const outcome = (S, flip) => {
  const C = clone(S), k = C.m.k, ev = C.ev.length;
  if (flip) press(C);
  for (let i = 0; i < 1200 && !C.over && C.m.k === k && !(C.m.vy > 0 && i > 2); i++) step(C, STEP);
  if (C.m.k > k) return 2;
  return C.ev.slice(ev).some((e) => e.k === "miss") ? 0 : 1;
};
const helix = (S) => {
  const a = outcome(S, true), b = outcome(S, false);
  return a > b || (a < 2 && b < 2 && S.m.vy > 0 && Math.sin(S.t * 91.7) > 0.97) ? [["press"]] : []; // when neither lands in a gap, shuffle the phase
};
const lanes = (S) => {
  const m = S.m, r = m.rows.find((q) => q.st === 0 && q.z > -9);
  if (!r) return [];
  let best = -1, bd = 9;
  for (let i = 0; i < S.p.lanes; i++) if (!r.blocked[i]) {
    const d = Math.abs(i - m.lane) - (r.coin === i ? 0.6 : 0);
    if (d < bd) (bd = d), (best = i);
  }
  return best >= 0 && best !== m.lane ? [["press", best]] : [];
};
const gate = (S) => {
  const g = S.m.gates.filter((q) => q.st === 0).sort((a, b) => b.z - a.z)[0];
  return g && g.c !== S.m.c && S.t - (S.m.last ?? -1) > 0.12 ? ((S.m.last = S.t), [["press"]]) : [];
};
const swing = (S) => {
  const m = S.m;
  if (!S.started) return [["press"]];
  if (m.at >= 0) {
    const C = clone(S);
    C.held = false;
    step(C, STEP);
    C.held = true;
    const best = C.m.best;
    for (let i = 0; i < 700 && !C.over && C.m.best === best && C.m.y > S.p.floor; i++) step(C, STEP);
    return C.m.best > best ? [["release"]] : [];
  }
  return S.held ? [] : [["press"]];
};
const drop = (S) => {
  const c0 = S.m.hoops.find((h) => h.st === 0);
  if (!c0) return S.held ? [["release"]] : [];
  const ok = ([h0, t1, h1]) => {
    const C = clone(S);
    for (let i = 0, t = 0; i < 900 && !C.over; i++, t += STEP) {
      C.held = t < t1 ? h0 : h1;
      step(C, STEP);
      const h = C.m.hoops.find((q) => q.cy === c0.cy);
      if (!h) return false;
      if (h.st) return h.st === 1;
    }
    return false;
  };
  const pols = [[false, 0, false], [true, 0, true]];
  for (const t of [0.1, 0.2, 0.3, 0.45, 0.6, 0.8]) pols.push([true, t, false], [false, t, true]);
  const pol = pols.find(ok);
  return pol && pol[0] !== S.held ? [[pol[0] ? "press" : "release"]] : [];
};
const nothing = () => [];
const wreck = (S) => (S.g.mode === "stack" && S.t > 0.4 && Math.abs(S.m.pos) > 3.2 ? [["press"]] : []);

export const BOTS = { stack, beat, flap, helix, lanes, gate, swing, drop };
export const WRECKERS = { stack: wreck };
export const idle = (S) => (S.started ? [] : [["press", 1]]);
export { nothing };

/** Play `game` with `bot` for up to `seconds` of game time at 60 steps a second; returns the final state. `until(S)` may stop it early. */
export function play(game, seed, bot, seconds = 60, until = () => false) {
  const S = create(game, seed), dt = STEP * 2;
  press(S, 1);
  release(S);
  for (let t = 0; t < seconds && !S.over && !until(S); t += dt) {
    for (const [a, lane] of bot(S)) a === "press" ? press(S, lane ?? 0) : release(S);
    step(S, dt);
  }
  return S;
}
