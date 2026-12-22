/** `x` limited to lo..hi. */
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** `x` limited to 0..1. */
export const clamp01 = (x: number): number => clamp(x, 0, 1);
