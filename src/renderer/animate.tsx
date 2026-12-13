// Animation as data: any component may carry `from`, `animate`, `exit` and `transition` (Moti's own props: opacity, scale, translateX, rotate…; values may be bound).
// `visible` (bound) false hides any component; one that moves plays `exit` first. With Reduce Motion on, everything lands at once.
import { lazy, Suspense, type ComponentType } from "react";
import type { MotionProps } from "./MotionBox";
import { Guard } from "./Guard";
import { useReduceMotion } from "./motion";
import type { ComponentRenderer } from "./Surface";

const Box = lazy(() => import("./MotionBox") as Promise<{ default: ComponentType<MotionProps> }>);
/** Settings → Look "Hide scores and streaks" (the command hide_scores): a component with `score: true` (a streak, a points total, a leaderboard) is not drawn. */
const CALM_KEY = "utopia:calm";
const calm = () => globalThis.localStorage?.getItem(CALM_KEY) === "1";
const moves = (d: Record<string, unknown>) => d.animate !== undefined || d.from !== undefined || d.exit !== undefined;

/** A renderer that takes the animation props; one without them renders as it did. */
export const withMotion = (R: ComponentRenderer): ComponentRenderer => {
  const Moving: ComponentRenderer = ({ def, node }) => {
    const still = useReduceMotion();
    const m = { from: node.resolve(def.from) as object, animate: node.resolve(def.animate) as object, exit: node.resolve(def.exit) as object, transition: still ? { type: "timing", duration: 0 } : (node.resolve(def.transition) as object) };
    const inner = <R def={{ ...def, animate: undefined, from: undefined, exit: undefined }} node={node} />;
    return <Guard fallback={inner}><Suspense fallback={inner}><Box {...m} visible={def.visible === undefined || node.bool(def.visible)} style={node.style}>{inner}</Box></Suspense></Guard>;
  };
  return (p) => (p.def.score === true && calm() ? null : moves(p.def) ? <Moving {...p} /> : p.def.visible !== undefined && !p.node.bool(p.def.visible) ? null : <R {...p} />); // `visible` false hides any component, moving or not
};
