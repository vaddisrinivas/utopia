// U2: your own icon for any app — a Material glyph, an emoji, or an image you pick — recoloured, kept in the home layout
// (home.ts) so an app update never loses it. `AppIcon` draws the override when set, else the app's own icon; the app menu's Icon (sys/appframe) sets it.
import { useEffect, useState } from "react";
import { Image } from "expo-image";
import { glyph } from "../renderer/kit";
import { appColor, readable, theme } from "../renderer/theme";
import { Icon } from "../renderer/ui";
import { onHome, resolveIcon, type IconLook } from "../utopia/home";
import type { UtopiaPackage } from "../utopia/package";

const c = theme.color;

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
