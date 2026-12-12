import { EINK_KEY, HIGH_CONTRAST_KEY, TARGET_SIZE_KEY, REDUCE_MOTION, REDUCE_MOTION_KEY, TEXT_SCALES, TEXT_SCALE_KEY } from "../../renderer/theme";
import { t, type StringKey } from "../strings";
import app from "../../../apps/system/accessibility.utopia.json";
import { choose, pills, type Sys } from "./kit";

const KEYS: Record<string, string> = { scale: TEXT_SCALE_KEY, contrast: HIGH_CONTRAST_KEY, motion: REDUCE_MOTION_KEY, target: TARGET_SIZE_KEY, eink: EINK_KEY };
const now = (what: string) => { const v = globalThis.localStorage.getItem(KEYS[what]); return what === "contrast" || what === "eink" ? (v === "on" ? "on" : "off") : (v ?? (what === "scale" || what === "target" ? "default" : "system")); };

/** Settings › Accessibility: text size, target size, high contrast, e-ink and reduce motion. */
export const accessibility: Sys = {
  app,
  state: () => ({
    scale: pills("scale", TEXT_SCALES, now("scale"), (k) => t(`accessibility.scale.${k}` as StringKey)),
    contrast: pills("contrast", ["off", "on"], now("contrast"), (k) => t(`accessibility.contrast.${k}` as StringKey)),
    target: pills("target", ["default", "48", "56"], now("target"), (k) => (k === "default" ? t("accessibility.scale.default") : k)),
    eink: pills("eink", ["off", "on"], now("eink"), (k) => t(`accessibility.contrast.${k}` as StringKey)),
    motion: pills("motion", REDUCE_MOTION, now("motion"), (k) => t(`accessibility.motion.${k}` as StringKey)),
  }),
  ops: { set: (a) => KEYS[String(a.what)] && choose(KEYS[String(a.what)], String(a.v), now(String(a.what)), "Accessibility changed") },
};
