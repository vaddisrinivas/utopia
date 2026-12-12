import { DIGITS_KEY, INDIC, LANG_KEY, installPack, lang, langName, languages, packs, removePack, t } from "../strings";
import { command } from "../commands";
import app from "../../../apps/system/language.utopia.json";
import { pills, type Sys } from "./kit";

const now = () => globalThis.localStorage.getItem(LANG_KEY) ?? "device";

/** Settings › Language: Utopia's own words in the device's language or one picked here. A change shows at once and is remembered on every device. */
export const language: Sys = {
  app,
  state: () => ({
    langs: pills("lang", ["device", ...languages()], now(), (k) => (k === "device" ? t("language.device") : langName(k))),
    // Indian languages only: 123 or native digits (a list of 0 or 1, so the section is there or not)
    digits: INDIC.includes(lang()) ? [{ head: t("language.digits"), note: t("language.digitsNote"), items: pills("digits", ["latin", "native"], globalThis.localStorage.getItem(DIGITS_KEY) === "native" ? "native" : "latin", (k) => t(k === "native" ? "language.digits.native" : "language.digits.latin")) }] : [],
    packs: Object.entries(packs()).map(([id, p]) => ({ id, label: t("language.remove", { name: p.name }) })),
  }),
  ops: {
    set: (a) => a.what === "digits" ? command("set_digits", { on: a.v === "native" }) : String(a.v) !== now() && command("set_language", { value: String(a.v) }), // the assistant's way too
    install: (a) => command("set_language", { value: installPack(String(a.json ?? "")) }), // a bad pack throws its problems, which are toasted
    remove: (a) => { removePack(String(a.v)); return command("set_language", { value: "device" }); },
  },
};
