// Card depth: a subtle tilt toward the pointer (web and desktop) or the phone's tilt, on Reanimated. Off under reduced motion; Card and List mount it only when asked (theme.depth or `depth: true`).
import { useEffect, type ReactNode } from "react";
import type { ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { at, type Point } from "./draw";
import { useReduceMotion } from "@utopia/core/motion";
import { device } from "@utopia/native/registry";
import { isWeb } from "@utopia/util/platform";
import { deviceTilt, pointerTilt } from "@utopia/blocks/depth";

type Listener = (beta: number, gamma: number) => void;
const listeners = new Set<Listener>();
let stop: (() => void) | undefined;
/** One motion sensor for every tilting card on a phone (a web page has the pointer, and its motion events need a permission prompt on iOS): it runs while any is on screen, measured from how the phone was held when the first appeared. */
function listen(f: Listener): () => void {
  listeners.add(f);
  if (listeners.size === 1 && !isWeb()) {
    let base: { beta: number; gamma: number } | undefined;
    void device.rotation(66, (r) => { base ??= r; listeners.forEach((l) => l(r.beta - base!.beta, r.gamma - base!.gamma)); }).then((s) => {
      if (!s) return;
      if (!listeners.size || stop) s(); else stop = s;
    }, () => undefined);
  }
  return () => { listeners.delete(f); if (!listeners.size) { stop?.(); stop = undefined; } };
}

const spring = { damping: 18, stiffness: 160 };
function Tilt({ children, style: outer }: { children: ReactNode; style?: ViewStyle }) {
  const rx = useSharedValue(0), ry = useSharedValue(0), box = useSharedValue([0, 0]);
  useEffect(() => listen((beta, gamma) => { const [x, y] = deviceTilt(beta, gamma); rx.set(withSpring(x, spring)); ry.set(withSpring(y, spring)); }), [rx, ry]);
  const style = useAnimatedStyle(() => ({ transform: [{ perspective: 900 }, { rotateX: `${rx.get()}deg` }, { rotateY: `${ry.get()}deg` }] }));
  const lean = (e: Point) => { const p = at(e); if (!p) return; const [x, y] = pointerTilt(p[0], p[1], box.get()[0], box.get()[1]); rx.set(withSpring(x, spring)); ry.set(withSpring(y, spring)); };
  const level = () => { rx.set(withSpring(0, spring)); ry.set(withSpring(0, spring)); };
  return <Animated.View style={[outer, style]} onLayout={(e) => { box.set([e.nativeEvent.layout.width, e.nativeEvent.layout.height]); }} onPointerMove={lean as never} onPointerLeave={level}>{children}</Animated.View>;
}
/** `children`, tipping a few degrees toward the pointer or the phone's tilt; plain `children` when reduced motion is asked for. */
export const Depth = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => (useReduceMotion() ? <>{children}</> : <Tilt style={style}>{children}</Tilt>);
