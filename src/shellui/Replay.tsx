// ADR 0070 (R2): plays a scripted track of steps over an app's real components on a throwaway copy (nothing is saved). A ghost pointer moves to each target, taps and types; reduced motion shows static steps with captions and a Next button.
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { w } from "@utopia/core/host";
import { AppView } from "@utopia/core/AppView";
import { frames, type DemoStep, type DemoTrack } from "../shell/demoTrack";
import { useReduceMotion } from "@utopia/core/motion";
import { theme } from "@utopia/theme/theme";

type Spot = { x: number; y: number; el: HTMLElement };
/** Where a step's target is on the page (web only: elsewhere there is no pointer and the caption carries the step). */
function locate(root: HTMLElement | null, t: DemoStep["target"]): Spot | null {
  if (!root || !t) return null;
  const all = [...root.querySelectorAll<HTMLElement>("*")];
  const el = t.selector ? root.querySelector<HTMLElement>(t.selector) : t.id ? root.querySelector<HTMLElement>(`[data-testid="${CSS.escape(t.id)}"]`) : all.find((e) => e.children.length === 0 && e.textContent?.trim() === t.label);
  if (!el) return null;
  const r = el.getBoundingClientRect(), b = root.getBoundingClientRect();
  return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, el };
}
/** The step's effect on the throwaway app. */
function apply(rt: AppRuntime, s: DemoStep, spot: Spot | null) {
  try {
    if (s.do === "open" && s.screen) void rt.run([{ go: s.screen }], {});
    else if (s.do === "set" && s.path) rt.write(s.path, s.value);
    else if (s.do === "tap") spot?.el.click();
    else if (s.do === "type" && spot) { // a real input gets the text through the value setter React listens to
      const el = spot.el instanceof HTMLInputElement || spot.el instanceof HTMLTextAreaElement ? spot.el : spot.el.querySelector("input,textarea");
      if (el) { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, s.text ?? ""); el.dispatchEvent(new Event("input", { bubbles: true })); }
    }
  } catch { /* a step that no longer fits the app is skipped, not fatal */ }
}

/** The app with its demo playing; `onDone` when the last step is over (or the person closes it). */
export function Replay({ pkg, track, onDone }: { pkg: UtopiaPackage; track: DemoTrack; onDone: () => void }) {
  const reduced = useReduceMotion(), list = useMemo(() => frames(track, reduced), [track, reduced]);
  const rt = useMemo(() => new AppRuntime(pkg, track.seed as never, { save: () => undefined, toast: () => undefined }), [pkg, track]);
  const [i, setI] = useState(0), [spot, setSpot] = useState<Spot | null>(null), [root, setRoot] = useState<HTMLElement | null>(null);
  const f = list[i];
  useEffect(() => {
    if (!f) return;
    const at = f.point || f.step.do === "tap" || f.step.do === "type" ? locate(root, f.step.target) : null;
    setSpot(f.point ? at : null);
    apply(rt, f.step, at);
    if (reduced) return;
    const t = setTimeout(() => (i + 1 < list.length ? setI(i + 1) : track.loop ? setI(0) : onDone()), f.ms);
    return () => clearTimeout(t);
  }, [i, f, rt, reduced, list.length, root, track.loop, onDone]);
  const last = i + 1 >= list.length;
  return (
    <View style={{ flex: 1 }}>
      <View ref={(v) => setRoot((v as unknown as HTMLElement | null) && typeof document !== "undefined" ? (v as unknown as HTMLElement) : null)} style={{ flex: 1 }} pointerEvents="none"><AppView runtime={rt} /></View>
      {spot ? <View pointerEvents="none" style={{ position: "absolute", left: spot.x - 10, top: spot.y - 10, width: 20, height: 20, borderRadius: theme.round.lg, backgroundColor: theme.color.text, opacity: 0.55 }} testID="demo-pointer" /> : null}
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: theme.space(3), gap: theme.space(2), backgroundColor: theme.color.surface }}>
        {f?.caption ? <Text style={{ color: theme.color.text }} accessibilityLiveRegion="polite">{w(f.caption)}</Text> : null}
        <View style={{ flexDirection: "row", gap: theme.space(3) }}>
          {reduced && !last ? <Pressable accessibilityRole="button" onPress={() => setI(i + 1)}><Text style={{ color: theme.color.text }}>{w("Next")}</Text></Pressable> : null}
          <Pressable accessibilityRole="button" onPress={onDone}><Text style={{ color: theme.color.text }}>{reduced && last ? w("Done") : w("Skip")}</Text></Pressable>
        </View>
      </View>
    </View>
  );
}
