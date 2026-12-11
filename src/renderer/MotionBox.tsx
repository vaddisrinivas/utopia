// Moti (on Reanimated) for the animation props; loaded only when a component has one (animate.tsx).
import { AnimatePresence, MotiView } from "moti";
import type { ReactNode } from "react";

export type MotionProps = { from?: object; animate?: object; exit?: object; transition?: object; visible: boolean; style?: object; children: ReactNode };
export default function MotionBox({ visible, children, style, ...m }: MotionProps) {
  return <AnimatePresence>{visible ? <MotiView key="m" style={style} {...(m as object)}>{children}</MotiView> : null}</AnimatePresence>;
}
