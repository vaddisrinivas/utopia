import { ACCENTS, ACCENT_KEY, DENSITIES, DENSITY_KEY, FONTS, FONT_KEY, THEME_KEY, THEME_PACK_KEY, WALLPAPER_ACCENT_KEY, installThemePack, removeThemePack, resolveAccent, theme, themePacks } from "../../renderer/theme";
import { t, type StringKey } from "../strings";
import app from "../../../apps/system/appearance.utopia.json";
import { command } from "../commands";
import { choose, pills, type Sys } from "./kit";

const KEYS: Record<string, [key: string, fallback: string]> = { mode: [THEME_KEY, "system"], accent: [ACCENT_KEY, "default"], density: [DENSITY_KEY, "comfortable"], font: [FONT_KEY, "system"], pack: [THEME_PACK_KEY, "none"] };
const now = (what: string) => globalThis.localStorage.getItem(KEYS[what][0]) ?? KEYS[what][1];
const ACCENT_IDS = ["default", ...Object.keys(ACCENTS).filter((k) => k !== "default"), "wallpaper"];

/** Settings › Appearance: light/dark/auto, a theme pack, an accent colour, density and a base font. */
export const appearance: Sys = {
  app,
  state: () => {
    const wallpaper = globalThis.localStorage.getItem(WALLPAPER_ACCENT_KEY), accent = now("accent");
    return {
      mode: pills("mode", ["system", "light", "dark"], now("mode"), (k) => t(`appearance.${k}` as StringKey)),
      accents: ACCENT_IDS.map((id) => ({ id, label: t(`appearance.accent.${id}` as StringKey), color: resolveAccent(id, theme.mode, wallpaper).accent, icon: accent === id ? "check-circle" : id === "wallpaper" ? "wallpaper" : "circle", on: accent === id })),
      density: pills("density", DENSITIES, now("density"), (k) => t(`appearance.${k}` as StringKey)),
      font: pills("font", Object.keys(FONTS), now("font"), (k) => t(`appearance.font.${k}` as StringKey)),
      pack: pills("pack", ["none", ...Object.keys(themePacks())], now("pack"), (k) => (k === "none" ? t("appearance.theme.none") : themePacks()[k].name)),
      packs: Object.entries(themePacks()).map(([id, p]) => ({ id, label: t("appearance.themeRemove", { name: p.name }) })),
    };
  },
  ops: {
    set: (a) => KEYS[String(a.what)] && choose(KEYS[String(a.what)][0], String(a.v), now(String(a.what)), "Appearance changed"),
    install: (a) => command("set_theme_pack", { value: installThemePack(String(a.json ?? "")) }), // a bad pack throws its problems, which are toasted
    remove: (a) => { removeThemePack(String(a.v)); return command("set_theme_pack", { value: "none" }); },
  },
};
