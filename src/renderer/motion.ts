import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { REDUCE_MOTION_KEY, pickReduceMotion, theme } from "./theme";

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
