---
title: Appearance and Accessibility
summary: Choose light or dark, accent colour, density, font, text size, contrast and reduced motion.
---

# Appearance and Accessibility

Make Utopia look and feel the way you want. Appearance changes colour, spacing and font. Accessibility changes text size, contrast and motion. Both apply to Utopia's screens and to every app you run in it.


![Settings → Appearance](img/settings-appearance.png)

## Change the look

Open **Settings → Appearance** (under *You*).

- **Match device, Light or Dark.** Match device follows your phone or computer each time Utopia opens.
- **Accent colour.** Pick Default, Blue, Violet, Teal, Green, Amber, Rose, Slate, or **Match wallpaper**. The accent colours buttons, selected items, links and icons. Every accent is adjusted to stay readable in light and dark. **Match wallpaper** takes the colour from your [home background](home.md) when it is a colour. With no colour background, it uses the default accent.
- **Density.** **Comfortable** or **Compact**. Compact tightens spacing across the whole shell.
- **Font.** **System**, **Serif** or **Mono**. These are fonts already on your device, so nothing is downloaded.

- **Theme pack.** A pack is one JSON file with light and dark colours, an accent, corner sizes, density and a font. Paste it under **Theme pack** and tap **Install and use**; **None** goes back to the built-in look. Your own accent, density or font choice below still wins over a pack's. Utopia refuses a pack whose text is hard to read (under 4.5:1). Remove a pack with its **Remove** button.

```json
{ "id": "ocean", "name": "Ocean", "accent": "#0ea5a0",
  "dark": { "bg": "#001018", "surface": "#08202b", "raised": "#0e2d3a", "text": "#e6f4f7" },
  "light": { "bg": "#eef8fa" },
  "round": { "sm": 4, "md": 8, "lg": 14 }, "density": "compact",
  "font": { "family": "Georgia" } }
```

Colour names are the ones in the built-in palettes (`bg`, `surface`, `raised`, `border`, `text`, `muted`, `accent`, `accentText`, `danger`, `good`, `warn`, `scrim`, `series`). Anything you leave out stays as it is. A font is either a name already on the device, or `{ "family": "Fancy", "file": "https://example.org/fancy.ttf" }`: Utopia downloads the font file once and draws in the system font until it arrives. The built-in accents, fonts and densities are the same kind of data a pack can choose from.

Changing any of these reloads Utopia, so the new look is there from the first screen with no flash.

## Make it easier to read and use

Open **Settings → Accessibility** (under *You*).

- **Text size.** Small, Default, Large, Larger or Largest. This scales all text, in the shell and in apps. Spacing doesn't change. The scale runs from about 85% to 150% of the default.
- **High contrast.** Off or On. On makes text pure black (light) or white (dark), brightens secondary text and makes borders easier to see.
- **Reduce motion.** **Match device**, **On** or **Off**. On removes fades, auto-advancing carousels and scrolling marquees. Match device follows your phone or computer's reduce-motion setting.

These also reload Utopia when you change them.

## Tips

- Pair **Larger** text with **Compact** density if things get cramped, or use **Comfortable** for more space.
- High contrast works with any accent and any mode.
- Settings search finds these by words like "dark", "text size" or "motion".

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

## Limits

- The font choice is limited to System, Serif and Mono.
- These choices are kept on this device and don't follow you to others.
