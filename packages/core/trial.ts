// Try a look before keeping it (T018), and put settings back one group at a time (T020). Pure over a key-value store, so it runs before the theme reads its keys.
import { ACCENT_KEY, DENSITY_KEY, EINK_KEY, FONT_KEY, HIGH_CONTRAST_KEY, LOOK_KEY, REDUCE_MOTION_KEY, TARGET_SIZE_KEY, TEXT_SCALE_KEY, THEME_KEY, THEME_PACK_KEY, WALLPAPER_ACCENT_KEY } from "@utopia/theme/theme";

import { readTrial, revertTrial, TRIAL_KEY, type Store } from "@utopia/theme/trialStore";
export { revertTrial,  } from "@utopia/theme/trialStore";
/** The look settings by group, so "Reset appearance" or "Reset accessibility" touches only its own. */
export const GROUPS: Record<string, string[]> = {
  appearance: [THEME_KEY, ACCENT_KEY, DENSITY_KEY, FONT_KEY, THEME_PACK_KEY, WALLPAPER_ACCENT_KEY, LOOK_KEY],
  accessibility: [TEXT_SCALE_KEY, HIGH_CONTRAST_KEY, REDUCE_MOTION_KEY, TARGET_SIZE_KEY, EINK_KEY],
};

/** Reset one group (or one key) to its default: removes the saved choice and nothing else. Returns the keys that were set. */
export function reset(s: Store, what: string): string[] {
  const keys = GROUPS[what] ?? (Object.values(GROUPS).flat().includes(what) ? [what] : []), had = keys.filter((k) => s.getItem(k) !== null);
  had.forEach((k) => s.removeItem(k));
  return had;
}
/** Set `values` for `ms`: the first trial remembers what was there; a second one keeps that first memory. Until it is kept, the old values come back. */
export function startTrial(s: Store, values: Record<string, string>, ms: number, now = Date.now()): void {
  const prev = readTrial(s)?.prev ?? {};
  for (const k of Object.keys(values)) if (!(k in prev)) prev[k] = s.getItem(k);
  s.setItem(TRIAL_KEY, JSON.stringify({ until: now + ms, prev }));
  for (const [k, v] of Object.entries(values)) s.setItem(k, v);
}
/** Keep what is on trial. */
export const keepTrial = (s: Store): boolean => { const had = readTrial(s) !== null; s.removeItem(TRIAL_KEY); return had; };
/** Seconds left on a trial, or 0. */
export const trialLeft = (s: Store, now = Date.now()): number => Math.max(0, Math.ceil(((readTrial(s)?.until ?? 0) - now) / 1000));
