import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useEffect } from "react";
import { AppState, Platform } from "react-native";
import { surfaces } from "@utopia/runtime/package";
import { lockedOpen, restorable, resumeOf, saveResume, type Resume } from "@utopia/device/resume";
import { followScreens } from "@utopia/device/webBack";
import { openNow } from "@utopia/util/left";
import type { AppRuntime } from "@utopia/runtime/runtime";

/** Puts a freshly built runtime back on the screens it was left on (resume.ts); returns what it used, for the "picked up where you left off" line. */
export function restoreInto(id: string, rt: AppRuntime): Resume | null {
  const r = resumeOf(id), stack = restorable(r, surfaces(rt.pkg));
  if (stack.length < 2 || lockedOpen(rt.data, id)) return null;
  rt.resume(stack);
  return r;
}
/** The stack's own event, which the router's untyped navigation doesn't list. */
type Removable = { addListener(e: "beforeRemove", f: (e: { data: { action: { type: string } }; preventDefault(): void }) => void): () => void };
/** The web's Back and Forward move through the app's screens (webBack.ts). */
function useWebBack(rt: AppRuntime | null) {
  const navigation = useNavigation();
  useEffect(() => {
    if (Platform.OS !== "web" || !rt) return;
    const f = followScreens(window, rt, () => navigation.isFocused());
    const offs = [navigation.addListener("focus", f.sync), (navigation as unknown as Removable).addListener("beforeRemove", (e) => { if (f.leave(() => navigation.dispatch(e.data.action))) e.preventDefault(); })];
    return () => (offs.forEach((off) => off()), f.stop());
  }, [rt, navigation]);
}
/** Keeps the place when you leave the app or Utopia goes to the background. */
export function useKeepPlace(id: string, rt: AppRuntime | null) {
  useWebBack(rt);
  useEffect(() => { if (rt) openNow.set(id, rt); return () => void (openNow.get(id) === rt && openNow.delete(id)); }, [id, rt]);
  const keep = useCallback(() => void (rt && saveResume(id, rt.stack)), [id, rt]);
  useFocusEffect(useCallback(() => keep, [keep])); // the cleanup runs when the screen loses focus
  useEffect(() => { const s = AppState.addEventListener("change", (st) => st !== "active" && keep()); return () => s.remove(); }, [keep]);
}
