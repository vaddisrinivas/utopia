import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { coverRow, hasOwnLock, isLocked, needsCheck, onOwn, ownOpen, setOwnOpen } from "@utopia/runtime/shut";
import type { AppRuntime } from "@utopia/runtime/runtime";
import { library } from "./device";
import { lockedRow } from "./resume";

/** What lies over an open app: nothing, a blank (while Utopia isn't in front, so the app switcher's picture shows nothing), or the lock screen, which asks by itself when the person comes back to it ("auto") and waits for a tap when it was shut under their hands ("tap"). */
export type Cover = "" | "blank" | "auto" | "tap";
/** Shuts an app's own lock when it is left or Utopia goes to the background, and a locked entry left on screen; the app keeps running underneath, so what was typed is there after the check. */
export function useCover(id: string, rt: AppRuntime | null): Cover {
  const need = useSyncExternalStore(useCallback((f) => { const offs = [onOwn(f), library.onSave(f), library.onSynced(f)]; return () => offs.forEach((off) => off()); }, []), () => needsCheck(id), () => needsCheck(id));
  const [front, setFront] = useState(true), [ask, setAsk] = useState<Cover>(need ? "auto" : "");
  const next = !need ? "" : ask === "" ? (front ? "tap" : "blank") : ask === "blank" && front ? "auto" : ask;
  if (next !== ask) setAsk(next);
  const own = useSyncExternalStore(onOwn, () => ownOpen(id), () => false);
  useEffect(() => void (rt && hasOwnLock(rt.pkg) && (rt.data.$open === true) !== own && rt.write("/$open", own)), [rt, own]); // the app's own screens follow the lock, whoever turned it
  useFocusEffect(useCallback(() => () => setOwnOpen(id, false), [id]));
  useEffect(() => () => coverRow(id, false), [id]); // opened anew it starts on its first screen (resume.ts)
  useEffect(() => {
    const s = AppState.addEventListener("change", (st) => {
      setFront(st === "active");
      if (st !== "background") return;
      setOwnOpen(id, false);
      if (rt && rt.stack.length > 1 && lockedRow(rt.data)) coverRow(id, true);
    });
    return () => s.remove();
  }, [id, rt]);
  return next || (!front && rt && (isLocked(id) || (rt.stack.length > 1 && lockedRow(rt.data))) ? "blank" : "");
}
