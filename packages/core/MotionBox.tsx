// Moti (on Reanimated) for the animation props; loaded only when a component has one (animate.tsx).
import { AnimatePresence, MotiView } from "moti";
import type { ReactNode } from "react";
import { Easing } from "react-native-reanimated";
import { theme } from "@utopia/theme/theme";

export type MotionProps = { from?: object; animate?: object; exit?: object; transition?: object; visible: boolean; style?: object; children: ReactNode };
const fallback = { type: "timing", duration: theme.motion.base, easing: Easing.bezier(...(theme.motion.curve.match(/-?\d*\.?\d+/g)!.map(Number) as [number, number, number, number])) }; // no `transition`: the shared tokens
export default function MotionBox({ visible, children, style, transition = fallback, ...m }: MotionProps) {
  return <AnimatePresence>{visible ? <MotiView key="m" style={style} transition={transition as never} {...(m as object)}>{children}</MotiView> : null}</AnimatePresence>;
}
