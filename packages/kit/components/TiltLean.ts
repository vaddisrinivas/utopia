// What tips a card in a browser toward the pointer, on Reanimated; loaded only when a card has depth (Tilt.web.tsx).
import { useEffect, useRef, type RefObject } from "react";
import { useAnimatedReaction, useSharedValue, withSpring } from "react-native-reanimated";
import { pointerTilt } from "@utopia/blocks/depth";
import { at } from "./draw";

const spring = { damping: 18, stiffness: 160 };
/** `live` goes off when the tilt is taken away: a spring still moving then writes nothing. */
const turn = (el: HTMLElement | null, to: string, live: RefObject<boolean>) => { if (el && live.current) el.style.transform = to; };
export default function TiltLean({ box }: { box: RefObject<unknown> }) {
  const rx = useSharedValue(0), ry = useSharedValue(0), live = useRef(true);
  useAnimatedReaction(() => [rx.get(), ry.get()], ([x, y]) => turn(box.current as HTMLElement | null, `perspective(900px) rotateX(${x}deg) rotateY(${y}deg)`, live));
  useEffect(() => {
    live.current = true;
    const el = box.current as HTMLElement, tip = ([x, y]: [number, number]) => { rx.set(withSpring(x, spring)); ry.set(withSpring(y, spring)); };
    const lean = (e: PointerEvent) => { const p = at({ currentTarget: el, nativeEvent: { clientX: e.clientX, clientY: e.clientY } }); if (p) tip(pointerTilt(p[0], p[1], el.offsetWidth, el.offsetHeight)); }, level = () => tip([0, 0]);
    el.addEventListener("pointermove", lean); el.addEventListener("pointerleave", level);
    return () => { el.removeEventListener("pointermove", lean); el.removeEventListener("pointerleave", level); turn(el, "", live); live.current = false; };
  }, [box, rx, ry]);
  return null;
}
