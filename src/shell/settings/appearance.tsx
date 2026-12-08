import { reloadAppAsync } from "expo";
import { Pressable, View } from "react-native";
import { glyph } from "../../renderer/kit";
import { ACCENTS, ACCENT_KEY, DENSITIES, DENSITY_KEY, FONTS, FONT_KEY, THEME_KEY, WALLPAPER_ACCENT_KEY, resolveAccent, theme } from "../../renderer/theme";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import type { StringKey } from "../strings/en";
import { t } from "../strings";

const { color: c, round: r, space: s } = theme;
const MODES = ["system", "light", "dark"] as const;
const ACCENT_IDS = ["default", ...Object.keys(ACCENTS).filter((k) => k !== "default"), "wallpaper"];
const FONT_IDS = Object.keys(FONTS);

const get = (k: string) => globalThis.localStorage.getItem(k);
/** Every choice is read as the app loads (so no flash), so a change saves and reloads (a page reload on the web). */
const set = (k: string, v: string, now: string | null) => v !== now && (globalThis.localStorage.setItem(k, v), void reloadAppAsync("Appearance changed"));

/** A row of pills where one is chosen. */
const Pills = ({ keys, now, prefix, onPick }: { keys: readonly string[]; now: string; prefix: string; onPick: (k: string) => void }) => (
  <Row>{keys.map((k) => <Btn key={k} label={t(`${prefix}.${k}` as StringKey)} kind={now === k ? "primary" : "ghost"} onPress={() => onPick(k)} />)}</Row>
);

/** Appearance: light/dark/auto, an accent colour, density and a base font. */
export function Appearance() {
  const mode = get(THEME_KEY) ?? "system";
  const accent = get(ACCENT_KEY) ?? "default";
  const density = get(DENSITY_KEY) ?? "comfortable";
  const font = get(FONT_KEY) ?? "system";
  const wallpaper = get(WALLPAPER_ACCENT_KEY);
  return (
    <Section title={t("appearance.title")}>
      <Pills keys={MODES} now={mode} prefix="appearance" onPick={(k) => set(THEME_KEY, k, mode)} />
      <Row title={t("appearance.accent")} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(3) }}>
        {ACCENT_IDS.map((id) => {
          const col = resolveAccent(id, theme.mode, wallpaper).accent, on = accent === id;
          return (
            <Pressable key={id} role="radio" accessibilityState={{ checked: on }} accessibilityLabel={t(`appearance.accent.${id}` as StringKey)} onPress={() => set(ACCENT_KEY, id, accent)}
              style={{ width: s(9), height: s(9), borderRadius: r.pill, backgroundColor: col, alignItems: "center", justifyContent: "center", borderWidth: on ? 2 : 1, borderColor: on ? c.text : c.border }}>
              {id === "wallpaper" ? glyph("wallpaper", 18, resolveAccent(id, theme.mode, wallpaper).accentText) : on ? glyph("check", 18, resolveAccent(id, theme.mode, wallpaper).accentText) : null}
            </Pressable>
          );
        })}
      </View>
      <Row title={t("appearance.density")} />
      <Pills keys={DENSITIES} now={density} prefix="appearance" onPick={(k) => set(DENSITY_KEY, k, density)} />
      <Row title={t("appearance.font")} />
      <Pills keys={FONT_IDS} now={font} prefix="appearance.font" onPick={(k) => set(FONT_KEY, k, font)} />
      <Muted>{t("appearance.note")}</Muted>
    </Section>
  );
}
