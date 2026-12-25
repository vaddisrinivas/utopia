// The live activity's layout is drawn on iPhone only (liveLayout.ios.tsx); every other platform has none.
import type { LiveActivityFactory } from "expo-widgets";

export const liveFactory = (): LiveActivityFactory<{ title: string; line: string; progress?: number }> | null => null;
