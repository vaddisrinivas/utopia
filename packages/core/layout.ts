// Responsive hints (U040): an app file names how a Row adapts; the renderer reads the window, so one file fits phone, tablet, desktop and a folded or split window.
import { createContext, useContext } from "react";
import { useWindowDimensions } from "react-native";
import { theme } from "@utopia/theme/theme";

/** Material window size classes by width in points (the `breakpoint` tokens): phone, small tablet or unfolded phone, tablet or desktop. */
const WINDOW_CLASSES = ["compact", "medium", "expanded"] as const;
export type WindowClass = (typeof WINDOW_CLASSES)[number];
export const windowClass = (width: number): WindowClass => (width < theme.breakpoint.medium ? "compact" : width < theme.breakpoint.expanded ? "medium" : "expanded");
/** The window class right now, following resizes (a split view, a fold, a rotated screen). */
export const Content = createContext<number | null>(null); // width left for the app after shell sidebars; null = the whole window
export const useWindowClass = (): WindowClass => { const w = useWindowDimensions().width, c = useContext(Content); return windowClass(c ?? w); };
/** The shell's own decision (sidebar, tabs) stays window-based: it makes the content width, so it cannot read it. */
export const useShellClass = (): WindowClass => windowClass(useWindowDimensions().width);

/** `stackBelow: "medium"` stacks a Row's children while the window is narrower than medium; unknown or absent: never. */
export const stacked = (cls: WindowClass, stackBelow: unknown): boolean => WINDOW_CLASSES.includes(stackBelow as WindowClass) && WINDOW_CLASSES.indexOf(cls) < WINDOW_CLASSES.indexOf(stackBelow as WindowClass);

/** `columns: {"compact": 1, "medium": 2, "expanded": 3}` : how many children per line; the nearest smaller class fills a gap. 0 means the hint is absent or unusable. */
export const columnsFor = (cls: WindowClass, columns: unknown): number => {
  if (!columns || typeof columns !== "object") return 0;
  const m = columns as Record<string, unknown>;
  for (let i = WINDOW_CLASSES.indexOf(cls); i >= 0; i--) { const n = m[WINDOW_CLASSES[i]]; if (typeof n === "number" && n >= 1 && n <= 12) return Math.floor(n); }
  return 0;
};

/** How many cards of at least `card` points fit a line `width` points wide with `gap` between them (at least 1). */
export const cardColumns = (width: number, card: number, gap: number): number => Math.max(1, Math.floor((width + gap) / (card + gap)));
