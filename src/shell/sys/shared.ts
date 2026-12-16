// Shared capabilities (ADR 0036): registered once, used by many system apps. `settings.set` is every look/language pref; `nav.go` opens a screen;
// `library.*` act on installed apps (lists, app settings); `people` is one app's share state.
import { EINK_KEY, HIGH_CONTRAST_KEY, DEFAULT_LOOK, LOOK_KEY, REDUCE_MOTION_KEY, TARGET_SIZE_KEY, TEXT_SCALE_KEY, THEME_KEY, THEME_PACK_KEY, ACCENT_KEY, DENSITY_KEY, FONT_KEY } from "../../renderer/theme";
import { LANG_KEY } from "../strings";
import { command } from "../commands";
import "./nav";
import { ops } from "../capabilities";
import { choose, pills } from "./kit";

const PREFS: Record<string, [key: string, fallback: string]> = {
  mode: [THEME_KEY, "system"], accent: [ACCENT_KEY, "default"], density: [DENSITY_KEY, "comfortable"], font: [FONT_KEY, "system"], pack: [THEME_PACK_KEY, "none"], look: [LOOK_KEY, DEFAULT_LOOK],
  scale: [TEXT_SCALE_KEY, "default"], contrast: [HIGH_CONTRAST_KEY, "off"], motion: [REDUCE_MOTION_KEY, "system"], target: [TARGET_SIZE_KEY, "default"], eink: [EINK_KEY, "off"],
};
const look = new Set(["mode", "accent", "density", "font", "pack", "look"]);
/** A pref as saved on this device (what a row of pills shows chosen). */
export const now = (what: string) => {
  const v = globalThis.localStorage.getItem(PREFS[what][0]);
  return what === "contrast" || what === "eink" ? (v === "on" ? "on" : "off") : (v ?? PREFS[what][1]);
};
/** A row of pills for one pref, the saved choice marked (`label` turns a key into words). */
export const pick = (what: string, keys: readonly string[], label: (k: string) => string) => pills(what, keys, now(what), label);
export const lang = () => globalThis.localStorage.getItem(LANG_KEY) ?? "device";

ops("settings", {
  set: ["Change a look, accessibility or language pref (mode accent density font pack look scale contrast motion target eink lang digits); it saves and reloads Utopia", "what:string v:string", (a) => {
    const what = String(a.what), v = String(a.v);
    if (what === "digits") return command("set_digits", { on: v === "native" });
    if (what === "calendar") return command("set_calendar", { value: v });
    if (what === "lang") return v !== lang() && command("set_language", { value: v });
    if (!PREFS[what]) throw new Error(`No setting ${what}`);
    return choose(PREFS[what][0], v, now(what), look.has(what) ? "Appearance changed" : "Accessibility changed");
  }],
});
