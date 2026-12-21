// What a TV needs that is not a screen (docs/decisions/0034-tv.md): whether this is one, and which way a remote's arrow goes.
// No React and no theme in here: theme.ts reads `isTV` at load, and tests run `nearest` without a browser.
import { Platform } from "react-native";
import { isWeb, osName } from "@utopia/util/platform";

/** The seven keys of a remote, from its own buttons or from a phone acting as one (packages/device/tvRoom.ts). */
export const TV_KEYS = ["up", "down", "left", "right", "ok", "back", "menu"] as const;
export type TvKey = (typeof TV_KEYS)[number];

const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent);
const flag = (): string | null | undefined => {
  if (!isWeb() || typeof location === "undefined") return undefined;
  const q = new URLSearchParams(location.search).get("tv"); // ?tv=1 turns it on and is kept, ?tv=0 turns it off
  if (q === "1" || q === "0") try { localStorage.setItem("utopia:tv", q); } catch { /* storage may be off */ }
  try { return q ?? localStorage.getItem("utopia:tv"); } catch { return q; }
};
/** A TV: Android TV or Google TV (React Native knows), a TV browser, or the web opened with `?tv=1`. Phones and desktops are never one by accident. */
export const isTV = (): boolean => {
  const f = flag();
  return f === "1" || (f !== "0" && (Platform.isTV || /\b(SmartTV|Tizen|Web0S|WebOS|AFTB|AFTM|BRAVIA|CrKey|GoogleTV|AppleTV)\b/i.test(ua())));
};

/** Apple TV: the iOS build of react-native-tvos (an Android TV build is `isTV()` without this). */
export const isTVOS = (): boolean => osName() === "ios" && !!Platform.isTV;

export type Box = { x: number; y: number; w: number; h: number };
const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
/**
 * Which box the arrow goes to: the nearest one that lies that way. A box that shares some of `from`'s row (or column) beats any that doesn't,
 * so a row stays a row; failing that, sideways drift counts double. Boxes that only overlap `from` don't count.
 * Returns an index into `to`, or -1 when nothing lies that way.
 */
export function nearest(from: Box, to: Box[], dir: "up" | "down" | "left" | "right"): number {
  const f = mid(from), horiz = dir === "left" || dir === "right", sign = dir === "up" || dir === "left" ? -1 : 1;
  let best = -1, bestScore = Infinity;
  to.forEach((b, i) => {
    const m = mid(b), along = (horiz ? m.x - f.x : m.y - f.y) * sign, across = Math.abs(horiz ? m.y - f.y : m.x - f.x);
    const gap = horiz ? (sign > 0 ? b.x - (from.x + from.w) : from.x - (b.x + b.w)) : sign > 0 ? b.y - (from.y + from.h) : from.y - (b.y + b.h);
    if (along <= 0 || gap < -1) return; // behind, or beside and overlapping
    const shares = horiz ? b.y < from.y + from.h && b.y + b.h > from.y : b.x < from.x + from.w && b.x + b.w > from.x;
    const score = shares ? along : 1e6 + along + across * 2;
    if (score < bestScore) (bestScore = score), (best = i);
  });
  return best;
}
