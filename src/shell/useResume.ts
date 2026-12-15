import { useFocusEffect } from "expo-router";
import { useCallback, useEffect } from "react";
import { AppState } from "react-native";
import { surfaces } from "../../packages/runtime/package";
import { restorable, resumeOf, saveResume, type Resume } from "../../packages/device/resume";
import type { AppRuntime } from "../../packages/runtime/runtime";

/** Puts a freshly built runtime back on the screens it was left on (resume.ts); returns what it used, for the "picked up where you left off" line. */
export function restoreInto(id: string, rt: AppRuntime): Resume | null {
  const r = resumeOf(id), stack = restorable(r, surfaces(rt.pkg));
  if (stack.length < 2) return null;
  rt.stack = stack;
  return r;
}
/** Keeps the place when you leave the app or Utopia goes to the background. */
export function useKeepPlace(id: string, rt: AppRuntime | null) {
  const keep = useCallback(() => void (rt && saveResume(id, rt.stack)), [id, rt]);
  useFocusEffect(useCallback(() => keep, [keep])); // the cleanup runs when the screen loses focus
  useEffect(() => { const s = AppState.addEventListener("change", (st) => st !== "active" && keep()); return () => s.remove(); }, [keep]);
}
