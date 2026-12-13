import { ACCENTS, DENSITIES, FONTS, WALLPAPER_ACCENT_KEY, installThemePack, removeThemePack, resolveAccent, theme, themePacks } from "../../renderer/theme";
import { ops, provide, system } from "../capabilities";
import { t, type StringKey } from "../strings";
import app from "../../../apps/system/appearance.utopia.json";
import { command } from "../commands";
import { pills } from "./kit";
import { now } from "./shared";

const ACCENT_IDS = ["default", ...Object.keys(ACCENTS).filter((k) => k !== "default"), "wallpaper"];

/** Settings › Appearance: light/dark/auto, a theme pack, an accent colour, density and a base font (changed by `settings.set`). */
provide("appearance", "Rows of choices for mode, accent swatches, density, font and theme packs, the chosen one marked", () => {
  const wallpaper = globalThis.localStorage.getItem(WALLPAPER_ACCENT_KEY), accent = now("accent");
  return {
    mode: pills("mode", ["system", "light", "dark"], now("mode"), (k) => t(`appearance.${k}` as StringKey)),
    accents: ACCENT_IDS.map((id) => ({ id, label: t(`appearance.accent.${id}` as StringKey), color: resolveAccent(id, theme.mode, wallpaper).accent, icon: accent === id ? "check-circle" : id === "wallpaper" ? "wallpaper" : "circle", on: accent === id })),
    density: pills("density", DENSITIES, now("density"), (k) => t(`appearance.${k}` as StringKey)),
    font: pills("font", Object.keys(FONTS), now("font"), (k) => t(`appearance.font.${k}` as StringKey)),
    pack: pills("pack", ["none", ...Object.keys(themePacks())], now("pack"), (k) => (k === "none" ? t("appearance.theme.none") : themePacks()[k].name)),
    packs: Object.entries(themePacks()).map(([id, p]) => ({ id, label: t("appearance.themeRemove", { name: p.name }) })),
  };
});
ops("appearance", {
  install: ["Install a theme pack pasted as JSON; a bad pack's problems are toasted", "json?:string", (a) => command("set_theme_pack", { value: installThemePack(String(a.json ?? "")) })],
  remove: ["Remove an installed theme pack", "v:string", (a) => { removeThemePack(String(a.v)); return command("set_theme_pack", { value: "none" }); }],
});
export const appearance = system("appearance", app);
