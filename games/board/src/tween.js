// A tiny tween engine: run(duration, fn(t01), ease) driven by the render loop.
export const ease = {
  linear: (t) => t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2,
  elastic: (t) => (t === 0 || t === 1 ? t : 2 ** (-9 * t) * Math.sin((t * 8 - 0.75) * ((2 * Math.PI) / 3)) + 1),
};

export const reduceMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const active = new Set();

/** Start a tween. Resolves when finished. */
export function tween(duration, fn, easing = ease.out, delay = 0) {
  const d = reduceMotion ? Math.min(duration, 0.08) : duration;
  return new Promise((resolve) => {
    active.add({ t: -delay, d, fn, easing, resolve });
  });
}

/** Advance all tweens by dt seconds (called once per frame). */
export function tick(dt) {
  for (const a of active) {
    a.t += dt;
    if (a.t < 0) continue;
    const k = Math.min(1, a.t / a.d);
    a.fn(a.easing(k), k);
    if (k >= 1) {
      active.delete(a);
      a.resolve();
    }
  }
}

export const busy = () => active.size;
