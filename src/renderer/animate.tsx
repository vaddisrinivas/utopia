// Animation as data: any component may carry `from`, `animate`, `exit` and `transition` (Moti's own props: opacity, scale, translateX, rotate…; values may be bound).
// `visible` (bound) false hides any component; `when` ({minWidth, maxWidth, platform}) limits it to a window size or platform (`only` "phone" | "wide" stays as `maxWidth` 599 | `minWidth` 600); one that moves plays `exit` first. With Reduce Motion on, everything lands at once.
import { lazy, Suspense, type ComponentType } from "react";
import type { MotionProps } from "./MotionBox";
import { Guard } from "./Guard";
import { useReduceMotion } from "./motion";
import { Pressable, useWindowDimensions } from "react-native";
import { osName } from "../../packages/device/platform";
import type { ComponentRenderer } from "./Surface";

const Box = lazy(() => import("./MotionBox") as Promise<{ default: ComponentType<MotionProps> }>);
/** Settings → Look "Hide scores and streaks" (the command hide_scores): a component with `score: true` (a streak, a points total, a leaderboard) is not drawn. */
const CALM_KEY = "utopia:calm";
const calm = () => globalThis.localStorage?.getItem(CALM_KEY) === "1";
/** `when` of a component's definition against the window: true when it should draw. */
export const shows = (d: Record<string, any>, width: number): boolean => {
  const w = (d.when ?? { ...(d.only === "phone" && { maxWidth: 599 }), ...(d.only === "wide" && { minWidth: 600 }) }) as { minWidth?: number; maxWidth?: number; platform?: string | string[] };
  return !((w.minWidth !== undefined && width < w.minWidth) || (w.maxWidth !== undefined && width > w.maxWidth) || (w.platform !== undefined && ![w.platform].flat().includes(osName())));
};
const moves = (d: Record<string, unknown>) => d.animate !== undefined || d.from !== undefined || d.exit !== undefined;

/** A renderer that takes the animation props; one without them renders as it did. */
export const withMotion = (R: ComponentRenderer): ComponentRenderer => {
  const Moving: ComponentRenderer = ({ def, node }) => {
    const still = useReduceMotion();
    const m = { from: node.resolve(def.from) as object, animate: node.resolve(def.animate) as object, exit: node.resolve(def.exit) as object, transition: still ? { type: "timing", duration: 0 } : (node.resolve(def.transition) as object) };
    const inner = <R def={{ ...def, animate: undefined, from: undefined, exit: undefined }} node={node} />;
    return <Guard fallback={inner}><Suspense fallback={inner}><Box {...m} visible={def.visible === undefined || node.bool(def.visible)} style={node.style}>{inner}</Box></Suspense></Guard>;
  };
  return (p) => { const w = useWindowDimensions().width, d = p.def, hide = !shows(d, w) || (d.score === true && calm()); if (hide) return null; const body = moves(d) ? <Moving {...p} /> : d.visible !== undefined && !p.node.bool(d.visible) ? null : <R {...p} />; return body && d.onPress !== undefined ? <Pressable role="button" aria-label={p.node.a11y["aria-label"] as string | undefined} onPress={() => p.node.dispatch(d.onPress)}>{body}</Pressable> : body; }; // `visible` false hides any component, moving or not; `when` ({minWidth, maxWidth, platform}) shows it on those windows alone; `onPress` makes any container a button
};
