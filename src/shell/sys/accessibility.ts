import { REDUCE_MOTION, TEXT_SCALES } from "../../renderer/theme";
import { provide, system } from "../capabilities";
import { t, type StringKey } from "../strings";
import app from "../../../apps/system/accessibility.utopia.json";
import { pills } from "./kit";
import { now } from "./shared";

/** Settings › Accessibility: text size, target size, high contrast, e-ink and reduce motion (changed by `settings.set`). */
provide("accessibility", "Rows of choices for text size, target size, contrast, e-ink and motion, the chosen one marked", () => ({
  scale: pills("scale", TEXT_SCALES, now("scale"), (k) => t(`accessibility.scale.${k}` as StringKey)),
  contrast: pills("contrast", ["off", "on"], now("contrast"), (k) => t(`accessibility.contrast.${k}` as StringKey)),
  target: pills("target", ["default", "48", "56"], now("target"), (k) => (k === "default" ? t("accessibility.scale.default") : k)),
  eink: pills("eink", ["off", "on"], now("eink"), (k) => t(`accessibility.contrast.${k}` as StringKey)),
  motion: pills("motion", REDUCE_MOTION, now("motion"), (k) => t(`accessibility.motion.${k}` as StringKey)),
}));
export const accessibility = system("accessibility", app);
