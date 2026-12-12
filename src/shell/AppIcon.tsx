// U2: your own icon for any app — a Material glyph, an emoji, or an image you pick — recoloured, kept in the home layout
// (home.ts) so an app update never loses it. `AppIcon` draws the override when set, else the app's own icon; the long-press
// menu opens `useIconPicker`'s sheet. Image upload reuses the existing `pickImage` native (device.ts) via its current API.
import { useEffect, useState, type ReactNode } from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { appColor, readable, theme } from "../renderer/theme";
import { Btn, Field, Icon, Muted, Sheet } from "../renderer/ui";
import { native } from "../utopia/device";
import { clearIconOverride, iconOverride, onHome, resolveIcon, setIconOverride, type IconLook } from "../utopia/home";
import type { UtopiaPackage } from "../utopia/package";

import { w } from "./strings/localize";
const { color: c, space: s, round: r, size: t } = theme;

/** A readable mark on a coloured tile: white, nudged until it reads on that colour (3:1); plain text on the raised tile. */
const onTile = (color?: string) => (color ? readable(c.white, appColor(color), 3) : c.text);

/** Draws a resolved look in a rounded square of `size`: an image fills it, else a glyph or emoji on the colour. */
const LookIcon = ({ look, size = 56 }: { look: IconLook; size?: number }) =>
  look.image ? <Image source={{ uri: look.image }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size * 0.28 }} contentFit="cover" />
  : look.glyph ? <Icon color={look.color} size={size}>{glyph(look.glyph, size * 0.5, onTile(look.color))}</Icon>
  : <Icon icon={look.emoji} color={look.color} size={size} />;

/** An app's icon anywhere it shows: the person's override when set (home.ts), else the app's own icon and colour. */
export const AppIcon = ({ app, size = 56 }: { app: UtopiaPackage; size?: number }) => {
  const [, tick] = useState(0);
  useEffect(() => onHome(() => tick((n) => n + 1)), []); // redraw when an override (or a pin/folder) changes
  return <LookIcon look={resolveIcon(app)} size={size} />;
};

type Mode = "glyph" | "emoji" | "image";
/** A handful of common Material glyphs to choose from (the kit's `glyph`, same set apps use). */
const GLYPHS = ["star", "favorite", "bolt", "bookmark", "home", "alarm", "event", "check-circle", "lightbulb", "palette", "music-note", "photo-camera", "map", "restaurant", "fitness-center", "work", "school", "shopping-cart", "pets", "wb-sunny", "nightlight-round", "local-cafe", "sports-esports", "brush", "calculate", "edit-note", "language", "public", "rocket-launch", "flag"];
const SWATCHES = theme.color.series;
const Swatch = ({ fill, on, mark, label, onPress }: { fill: string; on: boolean; mark?: ReactNode; label: string; onPress: () => void }) => (
  <Pressable role="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress}
    style={{ width: 34, height: 34, borderRadius: r.pill, backgroundColor: fill, borderWidth: on ? 3 : 1, borderColor: on ? c.accent : c.border, alignItems: "center", justifyContent: "center" }}>{mark}</Pressable>
);

function Picker({ app, onClose }: { app: UtopiaPackage; onClose: () => void }) {
  const cur = iconOverride(app.utopia.id);
  const [mode, setMode] = useState<Mode>(cur?.image ? "image" : cur?.emoji ? "emoji" : "glyph");
  const [glyphName, setGlyphName] = useState(cur?.glyph ?? "star");
  const [emoji, setEmoji] = useState(cur?.emoji ?? app.utopia.icon ?? "");
  const [image, setImage] = useState(cur?.image ?? "");
  const [color, setColor] = useState<string | undefined>(cur?.color);
  const [busy, setBusy] = useState(false);

  const fill = color ?? app.utopia.color;
  const canSave = mode === "image" ? !!image : mode === "emoji" ? !!emoji.trim() : !!glyphName;
  const look: IconLook = mode === "image" && image ? { image, color: fill } : mode === "emoji" ? { emoji: emoji.trim() || app.utopia.icon, color: fill } : { glyph: glyphName, color: fill };

  const pick = async () => {
    setBusy(true);
    try {
      const uri = await native("pickImage", { camera: true }); // existing native: returns a kept local photo URL, or undefined if cancelled
      if (typeof uri === "string" && uri) (setImage(uri), setMode("image"));
    } catch {
      /* cancelled, or the person hasn't allowed photos */
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    setIconOverride(app.utopia.id, mode === "image" ? { image, color } : mode === "emoji" ? { emoji: emoji.trim(), color } : { glyph: glyphName, color });
    onClose();
  };

  return (
    <Sheet open onClose={onClose} panel>
      <Text style={{ color: c.text, fontSize: t.lg, fontWeight: "700" }}>{w("{name} icon", { name: app.name })}</Text>
      <View style={{ alignItems: "center", paddingVertical: s(1) }}><LookIcon look={canSave ? look : resolveIcon(app)} size={76} /></View>
      <View style={{ flexDirection: "row", gap: s(2) }}>
        {(["glyph", "emoji", "image"] as Mode[]).map((m) => <Btn key={m} small label={m[0].toUpperCase() + m.slice(1)} kind={mode === m ? "primary" : "ghost"} onPress={() => setMode(m)} />)}
      </View>
      {mode === "glyph" ? (
        <ScrollView style={{ maxHeight: 176 }} contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
          {GLYPHS.map((g) => (
            <Pressable key={g} role="button" accessibilityLabel={g} accessibilityState={{ selected: glyphName === g }} onPress={() => setGlyphName(g)}
              style={{ padding: s(2), borderRadius: r.sm, borderWidth: 1, borderColor: glyphName === g ? c.accent : c.border, backgroundColor: glyphName === g ? c.raised : "transparent" }}>
              {glyph(g, 24, c.text)}
            </Pressable>
          ))}
        </ScrollView>
      ) : mode === "emoji" ? (
        <Field autoFocus value={emoji} onChangeText={setEmoji} placeholder={w("Type or paste an emoji")} accessibilityLabel={w("Emoji")} maxLength={8} />
      ) : (
        <View style={{ gap: s(2) }}>
          <Btn label={image ? w("Choose a different image") : w("Choose an image")} icon="photo-camera" disabled={busy} onPress={() => void pick()} />
          <Muted>{image ? w("Image chosen.") : w("Pick a photo to use as this app's icon.")}</Muted>
        </View>
      )}
      <Text style={{ color: c.muted, fontSize: t.sm, marginTop: s(1) }}>{w("Colour")}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
        <Swatch label={w("App's own colour")} fill={appColor(app.utopia.color ?? c.raised)} on={color === undefined} mark={glyph("refresh", 16, onTile(app.utopia.color))} onPress={() => setColor(undefined)} />
        {SWATCHES.map((sw) => <Swatch key={sw} label={w("Colour {sw}", { sw })} fill={appColor(sw)} on={color === sw} onPress={() => setColor(sw)} />)}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: s(2), marginTop: s(1) }}>
        <Btn label={w("Reset")} kind="ghost" onPress={() => (clearIconOverride(app.utopia.id), onClose())} />
        <View style={{ flexDirection: "row", gap: s(2) }}>
          <Btn label={w("Cancel")} kind="ghost" onPress={onClose} />
          <Btn label={w("Save")} kind="primary" disabled={!canSave} onPress={save} />
        </View>
      </View>
    </Sheet>
  );
}

/** The icon picker the long-press menu opens: `node` renders once per screen, `open(app)` shows it for an app. */
export function useIconPicker(): { node: ReactNode; open: (app: UtopiaPackage) => void } {
  const [app, setApp] = useState<UtopiaPackage | null>(null);
  return { node: app ? <Picker app={app} onClose={() => setApp(null)} /> : null, open: setApp };
}
