import { REDUCE_MOTION, TARGET_SIZE_KEY, TEXT_SCALES, TEXT_SCALE_KEY, type TextScale } from "@utopia/theme/theme";
import { ops, provide, system } from "../capabilities";
import { choose, lazyApp } from "./kit";
import { t, type StringKey } from "../strings";
import { w } from "../strings/localize";
import { ls } from "@utopia/util/store";
import { pick } from "./shared";
const app = lazyApp("accessibility");

/** Settings › Accessibility: text size, target size, high contrast, e-ink and reduce motion (changed by `settings.set`). */
provide("accessibility", "Rows of choices for text size, target size, contrast, e-ink and motion, the chosen one marked", () => ({
  scale: pick("scale", TEXT_SCALES, (k) => t(`accessibility.scale.${k}` as StringKey)),
  contrast: pick("contrast", ["off", "on"], (k) => t(`accessibility.contrast.${k}` as StringKey)),
  target: pick("target", ["default", "48", "56"], (k) => (k === "default" ? t("accessibility.scale.default") : k)),
  eink: pick("eink", ["off", "on"], (k) => t(`accessibility.contrast.${k}` as StringKey)),
  motion: pick("motion", REDUCE_MOTION, (k) => t(`accessibility.motion.${k}` as StringKey)),
  speed: pick("speed", ["slower", "normal", "faster"], (k) => ({ slower: w("Slower"), normal: w("Normal"), faster: w("Faster") })[k] ?? k),
  style: pick("style", ["gentle", "snappy"], (k) => ({ gentle: w("Gentle"), snappy: w("Snappy") })[k] ?? k),
}));
/** The one-tap large-controls preset (for a recipient who needs bigger text and touch targets): text one step under the largest, 56-point targets. */
type LargeControls = { scale: TextScale; target: "56" };
const LARGE_CONTROLS: LargeControls = { scale: "larger", target: "56" };
ops("accessibility", {
  large: ["Switch on large text and large touch targets in one tap; it saves and reloads Utopia", "", () => {
    choose(TEXT_SCALE_KEY, LARGE_CONTROLS.scale, ls().getItem(TEXT_SCALE_KEY), "Accessibility changed"); // shown at once; the targets need the reload
    return choose(TARGET_SIZE_KEY, LARGE_CONTROLS.target, globalThis.localStorage.getItem(TARGET_SIZE_KEY), "Accessibility changed");
  }],
});
export const accessibility = system("accessibility", app);
