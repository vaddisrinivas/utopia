import { useFocusEffect, useIsFocused } from "expo-router";
import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { coverRow, hasOwnLock, isLocked, needsCheck, onOwn, ownOpen, setOwnOpen } from "@utopia/runtime/shut";
import type { AppRuntime } from "@utopia/runtime/runtime";
import { driver } from "./deviceModule";
import { library } from "@utopia/device/device";
import { lockedRow } from "@utopia/device/resume";

/** What lies over an open app: nothing, a blank (while Utopia isn't in front, so the app switcher's picture shows nothing), or the lock screen, which asks by itself when the person comes back to it ("auto") and waits for a tap when it was shut under their hands ("tap"). */
export type Cover = "" | "blank" | "auto" | "tap";
/** The screens in front (one app can have two) whose words stay out of the app switcher. A phone takes its picture as the app is left, before a blank can be drawn, so it is told beforehand. */
const kept = new Set<string>();
const keepOut = (screen: string, on: boolean) => { if (on) kept.add(screen); else kept.delete(screen); driver.device()?.recents?.(kept.size > 0); };
/** Android before 2.8.12 kept the mark over a reload, and up to Android 12 refused every screenshot then: said anew at each start, for the screens in front by now. */
export const coverAtStart = () => keepOut("", false);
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
      if (rt && rt.stack.length > 1 && lockedRow(rt.data, id)) coverRow(id, true);
    });
    return () => s.remove();
  }, [id, rt]);
  const hides = useSyncExternalStore(useCallback((f) => { const offs = [onOwn(f), library.onSave(f), library.onSynced(f), rt?.processor.subscribe(f)]; return () => offs.forEach((off) => off?.()); }, [rt]), () => isLocked(id) || (!!rt && rt.stack.length > 1 && lockedRow(rt.data, id)), () => false);
  const me = useId(), shows = useIsFocused() && hides; // not the focus and blur events: a screen opened and covered in one go never gets a blur
  useEffect(() => { if (!shows) return; keepOut(me, true); return () => keepOut(me, false); }, [me, shows]);
  return next || (!front && rt && hides ? "blank" : "");
}
