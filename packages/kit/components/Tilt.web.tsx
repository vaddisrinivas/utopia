// Card depth in a browser: the box is here from the start, what tips it (TiltLean.ts, with Reanimated) loads with the first card that has depth. It moves the box from inside and never goes around the content, so nothing typed, focused or scrolled is lost when it arrives; if it can't load, the card lies flat. Phones: Tilt.tsx.
import { lazy, Suspense, useRef, type ComponentRef, type ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import { Guard } from "@utopia/core/Guard";
import { useReduceMotion } from "@utopia/core/motion";

const Lean = lazy(() => import("./TiltLean"));
export const Depth = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => {
  const box = useRef<ComponentRef<typeof View>>(null), still = useReduceMotion();
  return <View ref={box} style={style}>{children}{still ? null : <Guard><Suspense fallback={null}><Lean box={box} /></Suspense></Guard>}</View>;
};
