import { LANG_KEY, installPack, langName, languages, packs, removePack, t } from "../strings";
import { command } from "../commands";
import app from "../../../apps/system/language.utopia.json";
import { pills, type Sys } from "./kit";

const now = () => globalThis.localStorage.getItem(LANG_KEY) ?? "device";

/** Settings › Language: Utopia's own words in the device's language or one picked here. Like Appearance, a change saves and reloads. */
export const language: Sys = {
  app,
  state: () => ({
    langs: pills("lang", ["device", ...languages()], now(), (k) => (k === "device" ? t("language.device") : langName(k))),
    packs: Object.entries(packs()).map(([id, p]) => ({ id, label: t("language.remove", { name: p.name }) })),
  }),
  ops: {
    set: (a) => String(a.v) !== now() && command("set_language", { value: String(a.v) }), // the assistant's way too
    install: (a) => command("set_language", { value: installPack(String(a.json ?? "")) }), // a bad pack throws its problems, which are toasted
    remove: (a) => { removePack(String(a.v)); return command("set_language", { value: "device" }); },
  },
};
