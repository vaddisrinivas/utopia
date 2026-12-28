import { ACCENTS, DENSITIES, FONTS, LOOKS, WALLPAPER_ACCENT_KEY, installThemePack, removeThemePack, resolveAccent, theme, themePacks, type LookId } from "@utopia/theme/theme";
import { lookThumb } from "@utopia/theme/lookThumb";
import { ops, provide, system } from "../capabilities";
import { t, type StringKey } from "../strings";
import { command } from "../commands";
import { now, pick } from "./shared";
import { lazyApp } from "./kit";
const app = lazyApp("appearance");

const ACCENT_IDS = ["default", ...Object.keys(ACCENTS).filter((k) => k !== "default"), "wallpaper"];

/** Settings › Appearance: light/dark/auto, a theme pack, an accent colour, density and a base font (changed by `settings.set`). */
provide("appearance", "Rows of choices for mode, accent swatches, density, font and theme packs, the chosen one marked", () => {
  const wallpaper = globalThis.localStorage.getItem(WALLPAPER_ACCENT_KEY), accent = now("accent");
  return {
    looks: LOOKS.map((id: LookId) => ({ id, what: "look", label: t(`appearance.look.${id}` as StringKey), svg: lookThumb(id, theme.mode), on: now("look") === id, a11y: t(`appearance.look.${id}` as StringKey) })),
    mode: pick("mode", ["system", "light", "dark"], (k) => t(`appearance.${k}` as StringKey)),
    accents: ACCENT_IDS.map((id) => ({ id, label: t(`appearance.accent.${id}` as StringKey), color: resolveAccent(id, theme.mode, wallpaper).accent, icon: accent === id ? "check-circle" : id === "wallpaper" ? "wallpaper" : "circle", on: accent === id })),
    density: pick("density", DENSITIES, (k) => t(`appearance.${k}` as StringKey)),
    font: pick("font", Object.keys(FONTS), (k) => t(`appearance.font.${k}` as StringKey)),
    pack: pick("pack", ["none", ...Object.keys(themePacks())], (k) => (k === "none" ? t("appearance.theme.none") : themePacks()[k].name)),
    packs: Object.entries(themePacks()).map(([id, p]) => ({ id, label: t("appearance.themeRemove", { name: p.name }) })),
  };
});
ops("appearance", {
  install: ["Install a theme pack pasted as JSON; a bad pack's problems are toasted", "json?:string", (a) => command("set_theme_pack", { value: installThemePack(String(a.json ?? "")) })],
  remove: ["Remove an installed theme pack", "v:string", async (a) => { const id = String(a.v), r = now("pack") === id ? await command("set_theme_pack", { value: "none" }) : undefined; removeThemePack(id); return r; }], // only the pack in use is switched off (and reloads): before removing clears its key
});
export const appearance = system("appearance", app);
