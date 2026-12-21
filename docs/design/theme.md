# Theme & appearance tokens

> The whole design language (tokens, the one icon set, navigation by size, menus, states) is in [language.md](language.md) and ADR 0053. This page is the Settings side: the four appearance choices and what the kit reads.

All branding lives in `packages/theme/theme.ts`. The shell (screens, Settings, the `ui.tsx` kit) takes every colour,
text size, corner radius and gap from `theme`, so one scale holds and a change reaches everything. Apps render through
the rest of `packages/core` (A2UI); their colours come from the same palette. U2–U5 style against the tokens here — do
not add a theming engine or a second source of truth.

Four appearance choices are read **synchronously** as the first screen loads (like light/dark always has been), so
there is no flash. Each is one small `localStorage` key; changing any reloads the app so the new value is read at
startup. Nothing watches for live changes.

| Choice   | Key                       | Values                                        | Default       |
| -------- | ------------------------- | --------------------------------------------- | ------------- |
| Mode     | `utopia:theme`            | `light` · `dark` · `system`/unset (follow OS) | follow OS     |
| Accent   | `utopia:accent`           | an `ACCENTS` id, or `wallpaper`               | `default`     |
| Density  | `utopia:density`          | `comfortable` · `compact`                     | `comfortable` |
| Font     | `utopia:font`             | a `FONTS` id (`system`/`serif`/`mono`)        | `system`      |
| Wallpaper accent | `utopia:wallpaperAccent` | a `#rrggbb` a feature (U4) may sample  | —             |

## What the kit reads

```ts
import { theme } from "../renderer/theme";
const { color: c, size: t, round: r, space: s, fontFamily: f } = theme;
```

- `theme.color` — the chosen palette with the chosen accent laid over it. `c.accent` and `c.accentText` are the
  resolved pair; use `c.accent` for fills, selected states, links and icon tints (it stays ≥4.5:1 on `bg`/`surface`/
  `raised`), and `c.accentText` for text/marks drawn **on** `c.accent`. Everything else (`text`, `muted`, `danger`,
  `good`, `warn`, `border`, `series`, …) is unchanged.
- `theme.space(n)` — a gap/pad in density steps: `space(3)` is **12** comfortable, **9** compact. Because every gap,
  padding and row uses `space()`, density tightens the whole shell at once. **Never hard-code spacing** — go through
  `space()` so density works.
- `theme.fontFamily` — the base text family (or `undefined` for the system font). The kit spreads it onto its `Text`
  (`fontFamily: f`); a new shell `Text` should do the same so the font choice reaches it.
- `theme.size` (five sizes) and `theme.round` (three radii + `pill`) are unchanged and fixed. The home clock's 44 px is
  the one documented size outside the five (`test/style.test.ts`).
- `theme.mode` (`light`/`dark`) and `theme.density` (`comfortable`/`compact`) are available if a component must branch.

## Accents

`ACCENTS` is a record of one hue anchor each (`default` is `null` = keep the palette's own accent). `resolveAccent(id,
mode, wallpaper?)` returns `{ accent, accentText }`:

- `default`, and `wallpaper` when no valid sampled colour is stored, return the palette's own accent pair unchanged — so
  by default nothing moves and `theme.color` equals the base palette.
- A curated hue is nudged by `readable()` to clear 4.5:1 on the mode's `raised` (the hardest of the three surfaces), so
  one hex serves both light and dark; `accentText` is black or white, whichever contrasts more.

To add an accent: add one hex to `ACCENTS` and one label per language (`appearance.accent.<id>` in `strings/en.ts` +
`es.ts`). `test/style.test.ts` proves every accent stays readable in both modes.

## Density & fonts

- `densityStep(density)` is the spacing step (4 or 3); `theme.space` is `n => n * step`. Row height follows because rows
  pad with `space()`. The five text sizes do not change with density.
- `FONTS` maps an id to a platform-safe generic family (no font files to bundle): `system` (undefined = inherit),
  `serif`, `mono`.

## Picking (Settings › Appearance)

`src/shell/settings/appearance.tsx` writes the keys above and calls `reloadAppAsync`. Pure helpers `pick`,
`pickAccent`, `pickDensity`, `pickFont` each map a saved string (or junk) to a safe value and are unit-tested.

- Default look (Calm glass) is tuned light: flat quiet background, flat icon tiles (no gradient, gloss, ring or glow), hairline cards without blur, medium (500) labels, 10/14/20 radii, 200 ms base motion (DES1). Tune it in `look.glass`; only data changes.
