import { CAL_KEY, DIGITS_KEY, INDIC, calendarName, calendars, installPack, isPartial, lang, langName, languages, packs, removePack, t } from "../strings";
import { command } from "../commands";
import { ops, provide, system } from "../capabilities";
import { pills, lazyApp } from "./kit";
import { lang as chosen } from "./shared";
const app = lazyApp("language");

/** Settings › Language: Utopia's own words in the device's language or one picked here (changed by `settings.set`). A change shows at once and is remembered on every device. */
provide("language", "Languages to choose from, digits (Indian languages only: a list of 0 or 1) and installed language packs", () => ({
  langs: pills("lang", ["device", ...languages()], chosen(), (k) => (k === "device" ? t("language.device") : langName(k) + (isPartial(k) ? ` (${t("language.partial")})` : ""))),
  digits: [
    ...(INDIC.includes(lang()) ? [{ head: t("language.digits"), note: t("language.digitsNote"), items: pills("digits", ["latin", "native"], globalThis.localStorage.getItem(DIGITS_KEY) === "native" ? "native" : "latin", (k) => t(k === "native" ? "language.digits.native" : "language.digits.latin")) }] : []),
    ...(calendars().length > 1 ? [{ head: t("language.calendar"), note: "", items: pills("calendar", calendars(), globalThis.localStorage.getItem(CAL_KEY) ?? "gregory", calendarName) }] : []),
  ],
  packs: Object.entries(packs()).map(([id, p]) => ({ id, label: t("language.remove", { name: p.name }) })),
}));
ops("language", {
  install: ["Install a language pack pasted as JSON; a bad pack's problems are toasted", "json?:string", (a) => command("set_language", { value: installPack(String(a.json ?? "")) })],
  remove: ["Remove an installed language pack", "v:string", (a) => { const code = String(a.v), used = chosen() === code; removePack(code); return used ? command("set_language", { value: "device" }) : undefined; }],
});
export const language = system("language", app);
