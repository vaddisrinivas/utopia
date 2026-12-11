import { LANG_KEY, LANGUAGES, t, type Lang } from "../strings";
import { command } from "../commands";
import app from "../../../apps/system/language.utopia.json";
import { pills, type Sys } from "./kit";

const now = () => globalThis.localStorage.getItem(LANG_KEY) ?? "device";

/** Settings › Language: Utopia's own words in the device's language or one picked here. Like Appearance, a change saves and reloads. */
export const language: Sys = {
  app,
  state: () => ({ langs: pills("lang", ["device", ...Object.keys(LANGUAGES)], now(), (k) => (k === "device" ? t("language.device") : LANGUAGES[k as Lang][0])) }),
  ops: { set: (a) => String(a.v) !== now() && command("set_language", { value: String(a.v) }) }, // the assistant's way too
};
