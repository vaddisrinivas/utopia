// U2: your own icon for any app — a Material glyph, an emoji, or an image you pick — recoloured, kept in the home layout
// (home.ts) so an app update never loses it. `AppIcon` draws the override when set, else the app's own icon; the app menu's Icon (sys/appframe) sets it.
import { useEffect, useState } from "react";
import { Image } from "expo-image";
import { Icon } from "../renderer/ui";
import { onHome, resolveIcon, type IconLook } from "../../packages/device/home";
import type { UtopiaPackage } from "../../packages/runtime/package";

/** Draws a resolved look in a rounded square of `size`: an image fills it, else the icon (a name of the set, or an emoji) on the colour. */
const LookIcon = ({ look, size = 56 }: { look: IconLook; size?: number }) =>
  look.image ? <Image source={{ uri: look.image }} accessibilityIgnoresInvertColors style={{ width: size, height: size, borderRadius: size * 0.28 }} contentFit="cover" />
  : <Icon icon={look.glyph ?? look.emoji} color={look.color} size={size} />;

/** An app's icon anywhere it shows: the person's override when set (home.ts), else the app's own icon and colour. */
export const AppIcon = ({ app, size = 56 }: { app: UtopiaPackage; size?: number }) => {
  const [, tick] = useState(0);
  useEffect(() => onHome(() => tick((n) => n + 1)), []); // redraw when an override (or a pin/folder) changes
  return <LookIcon look={resolveIcon(app)} size={size} />;
};
