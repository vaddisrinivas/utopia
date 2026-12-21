// The one haptics table: how long each kind buzzes (ms) where only a vibration motor exists (web); phones map the kind to their own taps.
// What each kind is for, so apps and ops pick by meaning, not by feel. Motion durations are the theme's tokens (packages/theme/theme.ts).
export const HAPTIC_MS = { light: 15, medium: 30, heavy: 50, success: 40, warning: 60, error: 80, select: 8 } as const;
export type HapticKind = keyof typeof HAPTIC_MS;
export const HAPTIC_USE: Record<HapticKind, string> = {
  select: "a selection changed (picker, tab, toggle)",
  light: "a plain tap on a control",
  medium: "a drag snapped or a sheet settled",
  heavy: "a hard stop or a big action landed",
  success: "something was saved or finished",
  warning: "something was taken away (the toast offers Undo)",
  error: "an action failed",
};
export const isHaptic = (k: unknown): k is HapticKind => typeof k === "string" && Object.hasOwn(HAPTIC_MS, k);
