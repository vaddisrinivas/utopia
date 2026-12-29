import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform } from "react-native";
import { REDUCE_MOTION_KEY, pickReduceMotion, theme } from "@utopia/theme/theme";
import { isWeb } from "@utopia/util/platform";

// The Settings choice (Accessibility, U5): "on"/"off" override the OS, "system" (default) follows it. Read sync, like the other tokens; a change reloads the app.
const savedChoice = (): string | null => {
  try {
    return globalThis.localStorage?.getItem(REDUCE_MOTION_KEY) ?? null;
  } catch {
    return null;
  }
};

/** True while reduced motion is asked for: the Settings choice wins, else the system setting (react-native-web maps this to prefers-reduced-motion). Animated kit parts consult it. */
export function useReduceMotion(): boolean {
  const choice = pickReduceMotion(savedChoice());
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS === "web" && typeof matchMedia !== "function") return; // react-native-web answers "reduced" when it can't ask; no media query means no preference
    let gone = false;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (!gone) setOn(v); }, () => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => { gone = true; sub?.remove(); };
  }, []);
  return theme.eink || choice === "on" ? true : choice === "off" ? false : on;
}

/** An arrival style on the motion tokens (transform and opacity only): fades in while rising `distance` px (or, `scale`, growing from .98); replayed when `key` changes (`on` false: fades back out; `n`: list position, staggered); at once with reduced motion. Screens, sheets and toasts use it. */
export const useIn = (key?: unknown, how: "translateY" | "scale" = "translateY", on = true, n = 0) => {
  const still = useReduceMotion(), [v] = useState(() => new Animated.Value(+still)), m = theme.motion, [rest, setRest] = useState(false);
  useEffect(() => {
    const delay = on ? Math.min(n, 8) * m.stagger : 0, end = setTimeout(() => (v.setValue(+on), setRest(true)), delay + m.base + 200); // then a plain style, drawn by React: setting the value alone leaves the start in what a phone last laid out, and the next change of the page drew that (blank). It has to differ from what React laid out first, or React sends nothing: hence the start value; a fade cut short reports no end at all
    if (still || on) v.setValue(still ? +on : 0);
    if (!still) Animated.timing(v, { toValue: +on, delay, duration: m.base, easing: Easing.bezier(...(m.curve.match(/-?\d*\.?\d+/g)!.map(Number) as [number, number, number, number])), useNativeDriver: !isWeb() }).start(({ finished }) => { if (finished) v.setValue(+on); }); // the native driver leaves React's copy at the start value: set the end, or a later commit can draw it (an invisible screen on iOS)
    return () => { clearTimeout(end); setRest(false); };
  }, [v, still, key, on, n, m]);
  return rest ? { opacity: +on, transform: [{ [how]: how === "scale" ? 1 : 0 }] } : { opacity: v, transform: [{ [how]: v.interpolate({ inputRange: [0, 1], outputRange: how === "scale" ? [0.98, 1] : [m.distance, 0] }) }] } as object;
};
