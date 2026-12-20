// RN-free on purpose: scripts/eval-apps.mts runs under plain tsx and must not import the renderer chain.
export const DEFAULT_ATTEMPTS = 3;
export function resolveAttempts(raw: number | undefined, noRepair: boolean): number {
  const n = raw ?? (noRepair ? 1 : DEFAULT_ATTEMPTS);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--attempts must be a whole number of 1 or more, got ${raw}`);
  if (n < 2 && !noRepair) throw new Error("--attempts 1 allows no repair round, so freehand falls back to the plain guided list and scores near 0; pass --no-repair to do that on purpose");
  return n;
}
