---
title: Appearance and Accessibility
summary: Choose light or dark, accent colour, density, font, text size, touch target size, contrast, e-ink and reduced motion.
---

# Appearance and Accessibility

Make Utopia look and feel the way you want. Appearance changes colour, spacing and font. Accessibility changes text size, contrast and motion. Both apply to Utopia's screens and to every app you run in it.


![Settings → Appearance](img/settings-appearance.png)

## Change the look

Open **Settings → Appearance** (under *You*).

- **Match device, Light or Dark.** Match device follows your phone or computer each time Utopia opens. On a phone that changes while Utopia is open, it follows the next time you are on Home and nothing is running.
- **Accent colour.** Pick Default, Blue, Violet, Teal, Green, Amber, Rose, Slate, or **Match wallpaper**. The accent colours buttons, selected items, links and icons. Every accent is adjusted to stay readable in light and dark. **Match wallpaper** takes the colour from your [home background](home.md) when it is a colour. With no colour background, it uses the default accent.
- **Density.** **Comfortable** or **Compact**. Compact tightens spacing across the whole shell.
- **Font.** **System**, **Serif** or **Mono**. These are fonts already on your device, so nothing is downloaded.

- **Theme pack.** Utopia brings twelve bold ones, each with a light and a dark side: Green screen, Two-ink print, Loud newspaper, Neon sunset, Deep trench, Painted truck, Squiggle party, Drafting table, Candy counter, Grey page, Wedding silk and Night market. Tap one to use it, **None** to go back. You can also add your own: a pack is one JSON file with light and dark colours, an accent, corner sizes, density, a font and, if you like, `"depth": true` (Cards tip a little under the pointer or the phone's tilt; never with Reduce Motion). Paste it under **Theme pack** and tap **Install and use**. Your own accent, density or font choice below still wins over a pack's. Utopia refuses a pack whose text is hard to read (under 4.5:1). Remove a pack with its **Remove** button.

```json
{ "id": "ocean", "name": "Ocean", "accent": "#0ea5a0",
  "dark": { "bg": "#001018", "surface": "#08202b", "raised": "#0e2d3a", "text": "#e6f4f7" },
  "light": { "bg": "#eef8fa" },
  "round": { "sm": 4, "md": 8, "lg": 14 }, "density": "compact",
  "font": { "family": "Georgia" } }
```

Colour names are the ones in the built-in palettes (`bg`, `surface`, `raised`, `border`, `text`, `muted`, `accent`, `accentText`, `danger`, `good`, `warn`, `scrim`, `series`). Anything you leave out stays as it is. A pack may also have a `look` with page gradients (`ambient`), card shadows (`elevation`), the shape of icon tiles (`icon`) and heavier or capital lettering (`type`), for example `"look": { "icon": { "radius": 0 }, "type": { "label": { "upper": 1 } } }`. A mode with page gradients needs its own `bg`, `surface`, `raised` and `text`. High contrast and e-ink leave that part out. A font is either a name already on the device, or `{ "family": "Fancy", "file": "https://example.org/fancy.ttf" }`: Utopia downloads the font file once and draws in the system font until it arrives. The built-in accents, fonts and densities are the same kind of data a pack can choose from.

Changing any of these reloads Utopia, so the new look is there from the first screen with no flash.

## Make it easier to read and use

Open **Settings → Accessibility** (under *You*).

- **Text size.** Small, Default, Large, Larger or Largest. This scales all text, in the shell and in apps. Spacing doesn't change. The scale runs from about 85% to 150% of the default.
- **Touch target size.** Default (44), 48 or 56 points: the least size of a button, checkbox, chip or +/- control. It is independent of text size.
- **E-ink screen.** On draws black on white with no tints and no animation, and uses at least 48 point targets. Use it on a Boox or any e-paper panel.
- **High contrast.** Off or On. On makes text pure black (light) or white (dark), brightens secondary text and makes borders easier to see.
- **Reduce motion.** **Match device**, **On** or **Off**. On removes fades, auto-advancing carousels and scrolling marquees. Match device follows your phone or computer's reduce-motion setting.

**Large controls** (the `accessibility.large` op, for the assistant or a shortcut) sets Larger text and 56-point targets in one step, for someone who just needs it bigger. A button for it in the Accessibility screen is not added yet.

These also reload Utopia when you change them.

See also: [the accessibility conformance statement](accessibility-conformance.md).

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


## One look for everything

Every screen, and every app, is drawn from one set of **design tokens** (`src/renderer/theme.ts`): colour roles, five text sizes, three corner radii, a spacing step, four elevation levels and three motion times. There are four palettes: light, dark, and each with high contrast.

- **An app does not style itself.** Apps get the theme and, if they like, an accent. A component with `style`, `fontSize`, `padding`, `gap`, `borderRadius`, `backgroundColor` or similar keys is flagged by `utopia-check` ("would restyle the platform's look"), and `Text.color` may only be a theme colour (`text`, `muted`, `accent`, `danger`, `good`, `warn`, `onFill`). Drawing components (Skia, Svg, Sketch, Gradient…) paint their own picture and are exempt.
- **No raw values in Utopia's own code.** `test/style.test.ts` fails on a hard-coded colour, text size, corner radius, shadow or animation time outside `theme.ts`, in the shell and in the renderer. Marks of 6 or less (heat-map cells, bars) are geometry and may be literal.
- **See it all:** **Settings → Design** shows each palette (with high contrast), the accents, the type, corner, spacing, elevation and motion tokens, and the shell's components in the theme you use now.

## App families and presets

The catalog is grouped into **families** (tasks, notes, money, health, people, events, inventory, food, home, study, work, games and media). **Discover** has a second row of chips for them that narrows any category.

Near-duplicate apps are kept as **presets** of one base app: a small file in `apps/presets/<id>.preset.json` with `extends` (the base), `swap` (words changed everywhere, such as the name and icon) and `patch` (the rest). The catalog expands it to the full app at load, under its **old id**, so installed copies, links, shares and synced data carry on untouched. `test/presets.test.ts` proves every preset still expands to exactly the file it replaced.

- On an app's menu, **Other ways to use this** lists the app's base and presets, each with its one-line example; picking one gets it or opens it.
- **Create → Start from a template** takes a family, then one of its ready apps (or **Start blank**); **Change it with AI** opens Create on that app.
