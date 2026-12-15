# ADR 0053: One design language: tokens, one icon set, navigation by size

- Status: Proposed
- Date: 2026-12-14

## Context

About a thousand apps are generated and more will be regenerated. If each can decide how it looks, a later redo of the look means touching all of them. The shell already has most of a system (`theme.ts`, the `ui.tsx` kit, ADR 0040's one collection pattern, ADR 0034 TV). The audit below is what was left deciding its own look before this ADR (counts from master `245cc384`).

**Where look is decided today**

| Place | What it decided | Count |
|---|---|---|
| `packages/spec/v2/theme.tokens.json` | light and dark colours, three radii, nine text sizes, spacing step | the one file, but only these |
| `theme.ts` constants | e-ink colours (11), high-contrast text and ratios, motion times (3) and easing, elevation (3 levels x 4 numbers), the TV text factor 1.3, minimum targets 44 / 48 / 56, density step 3 | 30+ numbers outside the file |
| `layout.ts`, `_layout.tsx` | window classes at 600 / 840, but the sidebar at `WIDE = 900`, so a 768-point tablet had no navigation; the sidebar is 232 | 3 breakpoints for one idea |
| Settings keys | theme, accent, density, font, theme pack, text size, high contrast, target size, e-ink, reduce motion, wallpaper accent | 11 `utopia:*` keys (these stay) |
| App files | `utopia.color` per app (an accent; fine); `utopia.icon` an emoji | 1,027 colours; 1,080 emoji icons, 421 distinct |
| App files | raw hex in `Ring`, `Avatar`, `Glyph` colour (a white ring on a light surface is invisible) and a colour function | 39 + 12 in 28 apps |
| App files | an emoji starting the text of a heading, button or label | 3,782 texts in 1,016 apps |
| Renderer and shell | raw spacing numbers (`padding`, `margin`, `gap`) next to `space()`; raw radii | 123 raw vs 145 through `space()`; 6 raw radii. Raw colours, font sizes, shadows and durations are already 0 (`test/style.test.ts`) |
| Navigation | stack with a back arrow (phone); sidebar at 900 (desktop, tablet); a home top-row of icons; `Tabs` strip (39 apps); a row of buttons that becomes a segmented strip (about 629 apps navigate between screens); one app's own `NavBar` | 6 patterns |

**Icon sources today.** Emoji (1,080 app icons; 3,782 marks inside app text); `glyph()` over `@expo/vector-icons`, which reaches 15 sets by `set:name` (Material by default, MaterialCommunityIcons as `mdi:`, Ionicons, FontAwesome, Feather and others); A2UI's standard `Icon` names (camelCase, `shoppingCart`) turned into Material names by a regex; apps spelling the same idea as `edit`, `mdi:pencil-outline`, `pencil`. 93 distinct names in app files, three spellings of "share". Shell code: 28 `glyph()` calls with Material names.

**Inconsistencies that follow:** one app opens with a heading carrying a calendar emoji, the next with a vector icon, the next with none; a Ring drawn white; tabs that are a strip on a phone and a strip on a desktop; the sidebar missing on a tablet in portrait; icon weights (filled, outline, emoji) mixed on one screen.

## Decision

**One design language, in tokens and the renderer, never in an app file.** `docs/design/language.md` is the reference.

1. **Tokens.** `packages/spec/v2/theme.tokens.json` (W3C Design Tokens, DTCG 2025.10) is the single source of: colour roles in four palettes (dark, light, high contrast over either, e-ink), the type scale with a factor per form factor (phone, tablet, desktop, tv, watch, car), spacing and density, radius, elevation, motion, icon sizes, minimum targets per form factor, the window breakpoints, and the navigation sizes. `theme.ts` reads all of them; nothing is a constant in code. The Settings keys stay as the person's overrides.
2. **One icon set: Material Design Icons** (Pictogrammers, Apache-2.0), the font `@expo/vector-icons` already ships, through one function, `glyph(name, size, color)` in `src/renderer/glyph.tsx`. Names are MDI's own; outline is the house weight (filled only for a selected state). Older names and A2UI's camelCase names are read through one alias table (`glyphNames.ts`) so saved data and a model's output never break; files are written in MDI names. Emoji are only ever a person's own words (a note, a chosen mark), never a mark the shell or an app draws.
3. **An app picks an accent and an icon name, nothing else.** `utopia.color` (an accent, nudged to 4.5:1 per palette by `appColor`/`tinted`) and `utopia.icon` (an MDI name). Inside the screens an app names meaning, not paint: a tone (`accent`, `good`, `warn`, `danger`, `muted`, `text`, `series0`..`series7`) where a colour is allowed; no sizes, weights, radii, shadows, spacing or hex. A test fails the app (or a renderer file) that does.
4. **Navigation by size,** one declaration, from the window class and the form factor: phone (compact, under 600): five bottom tabs for Utopia's places, a back arrow and the app's title in the header inside an app, an app's own sections as a segmented strip that scrolls; tablet and desktop and web (medium and expanded, 600 and up): the sidebar (apps, folders, places) and an app's `Tabs` as a column beside the content once expanded; TV: no chrome, a focus grid driven by the arrow keys (ADR 0034), targets 56, text x1.3; watch: one column, one action at a time, drawn by the watch shell from the same tokens (ADR 0033); car: templates of the car platform, large targets, from the same tokens (ADR 0035).
5. **Menus: one pattern.** A thing with more than one action opens a `Menu` (a sheet on a phone, a popover where there is a pointer), from a long-press, a right-click, the menu key or the overflow button. Destructive items are last, in the danger tone, and ask first. A `Collection` row's `actions` are that menu.
6. **App chrome.** Title and back at the start; search, then the one primary action, then the overflow menu at the end; the app's own accent only on the primary action, the selected tab and the app icon.
7. **States.** Empty: an icon, one sentence, one action (`Empty`, a list's `empty`). Loading: the screen shows what it has and a progress line, never a blank; a list that is slow keeps its rows. Error: a `Banner` where it happened, with the way to try again. Offline: a quiet `Banner` that says what still works; the app never blocks on the network (ADR 0003).
8. **Edge cases are the renderer's job:** long text truncates or wraps (never overflows a row); right-to-left mirrors (start/end, not left/right); Indic scripts get the taller line height (`lh()`); large text scales type, not spacing, and wraps rows instead of clipping; high contrast raises text, muted text and borders; reduce motion zeroes the motion tokens; e-ink draws one ink, no tints, no motion; 0, 1 and 10,000 items each have a layout (empty state, a single row without a divider, a virtualised list).

## Why

- A look that lives in one file and one renderer can be redone once. A look that lives in 1,000 app files cannot, and the owner's bar is that no later UI redo is needed.
- MDI because the apps' needs are wide (bikes, babies, birds, beer, receipts, ledgers: 377 distinct marks were needed for the 421 emoji in use) and MDI has about 7,000 consistent, grid-aligned icons with outline variants; it is already in the app (a font the build ships, no network, no extra dependency, one family), and it is Apache-2.0. Importing one set instead of all 15 `@expo/vector-icons` sets also shrinks the web bundle.
- A test, not a review, holds the line: new apps are generated, and nobody reads 1,000 files.
- The form factor is read from the window and the platform, never asked of the app, so one file fits every device (ADR 0042).

## Alternatives considered

- **Lucide.** Best-looking stroke set, permissive (ISC), but about 1,500 icons: it lacks hundreds of the domain marks (`baby-bottle`, `bird`, `dumbbell`, `beer`) so a second set would return. It also needs per-icon SVG components through `react-native-svg`, on top of the font we already ship.
- **Material Symbols (variable font).** Google's current set with weight and fill axes; excellent, but `@expo/vector-icons` ships the older static Material Icons, and the variable font is 5 MB or more with no maintained React Native package. MDI is the same Material grid with far more marks.
- **Phosphor.** Handsome, MIT, six weights, but about 1,200 icons per weight and an extra package; same coverage problem as Lucide.
- **Keep emoji for app icons.** They are drawn by each platform's own artists: a different look on every device, never in the accent, and unreadable at small sizes on e-ink. Rejected for marks; kept for a person's own words.
- **Let apps carry a style block.** The thing this ADR exists to prevent.

## Consequences

- All 1,080 app files had `utopia.icon` rewritten from emoji to an MDI name, Icon and Glyph names rewritten to MDI, the emoji that began 1,119 headings and long texts removed (the app header already shows the icon), 16 emoji-only texts made icons, and raw colours on Ring, Avatar and Glyph removed or named as tones, by script (the apps carry no look decision; the script is mechanical and was not run by hand). The 2,660 short labels that begin with an emoji (a camera before "Photo") keep it in the file; the renderer already drew the emoji it knew as icons (`look.tsx`) and now draws all 430 it meets as icons of the one set (`emojiGlyphs.ts`), so no platform emoji drawing shows as a mark.
- `utopia.icon` accepts an emoji still (a person's own icon, an old app): `Icon` draws a name as a glyph and anything else as text. Text-only surfaces (a native widget, a home-screen icon drawn on a canvas) show an emoji icon and, for a name, the app's initial.
- The generators (`packages/forge`) write names and no emoji marks. `packages/runner/flows.ts` still prefixes picker labels with `utopia.icon`; with a name that reads as text (`calendar-month-outline Habits`). It is another lane's file and is listed as a follow-up.
- The sidebar now shows from 600 points, so a portrait tablet has navigation; a phone gets bottom tabs on the five places. The home screen's own top row of icons (inbox, back seat, settings) repeats the tabs; the `start` app should drop them on compact.
- The in-app section strip (a row of buttons) stays a top strip on a phone: a bottom bar needs a chrome slot outside the scroller (`AppPage`), which is a larger change to the app screen. `Tabs` becomes a side column on expanded windows.
- Open: watch and car draw themselves natively; they read the same tokens file but their shells are not changed here. Component packs (ADR for packs) and theme packs may override tokens but not icons.
- Reversing any of this needs a new ADR.
