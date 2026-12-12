// What every mode shares: seeded random, the world's item vocabulary, the speed curve, scoring and mistakes. Pure functions on the sim state S.

/** Seeded random in [0,1): the seed lives in the state, so a state can be cloned and replayed. */
export function rnd(S) {
  let t = (S.seed = (S.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const between = (S, a, b) => a + (b - a) * rnd(S);
export const pick = (S, n) => Math.min(n - 1, Math.floor(rnd(S) * n));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Items: the whole vocabulary of a world. x,y,z is the centre (y up, the player looks toward -z); c is a palette index (>=0) or a special colour
// (-1 accent, -2 ground, -3 danger, -4 white, -5 shade); e is glow 0..1; o is opacity.
export const box = (x, y, z, w, h, d, c, e = 0, o = 1) => ({ k: "b", x, y, z, w, h, d, c, e, o });
export const ball = (x, y, z, r, c, e = 0, o = 1) => ({ k: "o", x, y, z, r, c, e, o });
export const ring = (x, y, z, r, t, c, ax = "z", e = 0, o = 1) => ({ k: "r", x, y, z, r, t, ax, c, e, o });
export const line = (x, y, z, x2, y2, z2, r, c, e = 0, o = 1) => ({ k: "l", x, y, z, x2, y2, z2, r, c, e, o });
/** A ring sector of a tower: radii r0..r1, from angle a0 (measured from +z toward +x) over da, h tall, its bottom at y. */
export const arc = (x, y, z, r0, r1, a0, da, h, c, e = 0) => ({ k: "a", x, y, z, r0, r1, a0, da, h, c, e, o: 1 });

/** The speed multiplier the game's curve gives at this score: start, easing toward max with a time-constant of `ramp` points. */
export const speed = (S) => {
  const s = S.g.speed;
  return s.start + (s.max - s.start) * (1 - Math.exp(-S.score / s.ramp));
};
export const emit = (S, k, o = {}) => S.ev.push({ k, ...o });

/** A success: combo up, points (more for a perfect, times the combo multiplier up to scoring.combo). */
export function gain(S, perfect = false, at = {}) {
  const sc = S.g.scoring;
  S.combo++;
  S.maxCombo = Math.max(S.maxCombo, S.combo);
  const mult = Math.min(sc.combo ?? 1, 1 + Math.floor(S.combo / 5));
  S.score += (perfect ? (sc.perfect ?? sc.hit) : sc.hit) * mult;
  emit(S, perfect ? "perfect" : "hit", { combo: S.combo, ...at });
}
/** A mistake: combo lost, a life lost (a short grace after), and the game ends with the last life. Returns false while protected. */
export function hurt(S, at = {}) {
  if (S.over || S.inv > 0) return false;
  S.combo = 0;
  S.lives--;
  emit(S, "miss", at);
  if (S.lives <= 0) {
    S.over = true;
    emit(S, "over", at);
  } else S.inv = 1.3;
  return true;
}
/** End the game now (a fall, a missed block). */
export function end(S, at = {}) {
  if (S.over) return;
  S.lives = 0;
  S.over = true;
  emit(S, "over", at);
}
