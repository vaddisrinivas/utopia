// Reanimated needs its native runtime: tests get a View that keeps its children and values that hold what they are given.
import { createElement, type ReactNode } from "react";
import { View } from "react-native";

const Animated = { View: ({ children }: { children?: ReactNode }) => createElement(View, null, children) };
export default Animated;
export const useSharedValue = <T,>(value: T) => ({ value, get: () => value, set: (_v: T) => undefined });
export const useAnimatedStyle = () => ({});
export const withSpring = <T,>(value: T) => value;

export const Easing = { bezier: () => (t: number) => t };
