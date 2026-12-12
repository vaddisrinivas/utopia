// The Tap engine's core: one deterministic, fixed-step simulation for every one-touch game. A game file (game.tap) picks a mode and its numbers;
// the mode (src/modes/*.js) is the only code per mechanic. The sim never touches the DOM or the clock: same file + seed + inputs = same game.
// A mode exports { D, init, step, press, release?, view, laneX? }; `view(S)` describes the world as plain items that the 2D, 3D and AR renderers all draw.
import { emit, speed } from "./kit.js";
import * as stack from "./modes/stack.js";
import * as beat from "./modes/beat.js";
import * as flap from "./modes/flap.js";
import * as helix from "./modes/helix.js";
import * as lanes from "./modes/lanes.js";
import * as gate from "./modes/gate.js";
import * as swing from "./modes/swing.js";
import * as drop from "./modes/drop.js";

export const MODES = { stack, beat, flap, helix, lanes, gate, swing, drop };
export const STEP = 1 / 120;

export function create(game, seed = 1) {
  const M = MODES[game.mode];
  const S = { g: game, p: { ...M.D, ...game.play }, seed: seed | 0 || 1, seed0: seed | 0 || 1, t: 0, score: 0, combo: 0, maxCombo: 0, lives: game.lives, over: false, started: false, held: false, inv: 0, k: 1, taps: 0, ev: [], acc: 0, m: null };
  S.k = speed(S);
  M.init(S);
  return S;
}

/** Advance by `dt` seconds of play in fixed steps; nothing moves before the first press. */
export function step(S, dt) {
  const M = MODES[S.g.mode];
  S.acc += Math.min(dt, 0.25);
  while (S.acc >= STEP) {
    S.acc -= STEP;
    if (!S.started) continue;
    if (!S.over) {
      S.t += STEP;
      S.inv = Math.max(0, S.inv - STEP);
      S.k = speed(S);
    }
    M.step(S, STEP);
  }
}
/** A press: `lane` is the lane under the finger for lane games. The first press starts the game. */
export function press(S, lane = 0) {
  if (S.over) return;
  if (!S.started) {
    S.started = true;
    emit(S, "go");
  }
  S.held = true;
  S.taps++;
  MODES[S.g.mode].press(S, lane);
}
export function release(S) {
  S.held = false;
  if (S.started && !S.over) MODES[S.g.mode].release?.(S);
}
/** The picture of the world now: { items, cam: {t, dir, w, h}, p2: [xz, yy, yz] (the 2D shear), fog? }. */
export const view = (S) => MODES[S.g.mode].view(S);
/** The x of lane i (lane games only), so a tap in AR can name its lane. */
export const laneX = (S, i) => MODES[S.g.mode].laneX?.(S, i);
export const laneCount = (S) => (MODES[S.g.mode].laneX ? S.p.lanes : 0);
