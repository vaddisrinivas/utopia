// A game's palette (dark or light) and how an item's colour index becomes a colour. Shared by the 2D, 3D and HUD code.
const cache = new Map();
export function rgb(hex) {
  let v = cache.get(hex);
  if (!v) cache.set(hex, (v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))));
  return v;
}
export const toHex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const luma = (h) => (0.2126 * rgb(h)[0] + 0.7152 * rgb(h)[1] + 0.0722 * rgb(h)[2]) / 255;

/** The palette to use now: the game's dark or light one, plus the colours the engine derives (shade, ink). */
export function resolve(game, dark) {
  const p = (dark ? game.theme.dark : game.theme.light) ?? game.theme.dark;
  const isDark = luma(p.sky[0]) + luma(p.sky[1]) < 1.2;
  return { ...p, danger: p.danger ?? "#ff4d5e", shade: mix(p.ground, "#000000", 0.45), white: "#ffffff", dark: isDark, ink: isDark ? "#ffffff" : "#1b1630" };
}
/** An item's colour: >= 0 indexes the game's colours; -1 accent, -2 ground, -3 danger, -4 white, -5 shade. */
export const colorOf = (th, c) => (c >= 0 ? th.colors[c % th.colors.length] : [null, th.accent, th.ground, th.danger, th.white, th.shade][-c]);
