import { REDUCE_MOTION, TEXT_SCALES } from "../../renderer/theme";
import { provide, system } from "../capabilities";
import { t, type StringKey } from "../strings";
import app from "../../../apps/system/accessibility.utopia.json";
import { pick } from "./shared";

/** Settings › Accessibility: text size, target size, high contrast, e-ink and reduce motion (changed by `settings.set`). */
provide("accessibility", "Rows of choices for text size, target size, contrast, e-ink and motion, the chosen one marked", () => ({
  scale: pick("scale", TEXT_SCALES, (k) => t(`accessibility.scale.${k}` as StringKey)),
  contrast: pick("contrast", ["off", "on"], (k) => t(`accessibility.contrast.${k}` as StringKey)),
  target: pick("target", ["default", "48", "56"], (k) => (k === "default" ? t("accessibility.scale.default") : k)),
  eink: pick("eink", ["off", "on"], (k) => t(`accessibility.contrast.${k}` as StringKey)),
  motion: pick("motion", REDUCE_MOTION, (k) => t(`accessibility.motion.${k}` as StringKey)),
}));
export const accessibility = system("accessibility", app);
