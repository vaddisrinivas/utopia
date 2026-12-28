# The design language

One look for every app, on every device (ADR 0053). It lives in two places: the tokens file `packages/spec/v2/theme.tokens.json` and the renderer (`packages/core`). An app file never carries it. `test/design-language.test.ts` fails an app that does.

## What an app chooses

Two things, both in the `utopia` block:

```json
{ "utopia": { "id": "habits", "icon": "fire", "color": "#e4572e" } }
```

- `icon`: a name from the one icon set (below). Not an emoji.
- `color`: its accent, any `#rrggbb`. It is nudged to 4.5:1 against each palette (`appColor`, `tinted`), so one hex serves light, dark and high contrast. E-ink ignores it.

Inside the screens an app names **meaning**, never paint. Where a colour is allowed (`Glyph`, `Ring`, `Avatar`, `Badge`) it is a tone: `accent`, `good`, `warn`, `danger`, `muted`, `text`, or a chart colour `series0` to `series7`. There is no `fontSize`, `fontWeight`, radius, shadow, padding or hex in an app file. Colour in a person's own data (a note's colour, a swatch they pick) is content and is allowed.

## Tokens

One file, W3C Design Tokens (DTCG 2025.10). `theme.ts` reads it; a theme pack or an imported token file layers over it.

| Group | What it holds |
|---|---|
| `color.dark`, `color.light` | roles: `bg`, `surface`, `raised`, `border`, `text`, `muted`, `accent`, `accentText`, `danger`, `good`, `warn`, `scrim`, `series` 0 to 7. Text and meaning colours are at least 4.5:1 on `bg`, `surface` and `raised`; chart colours 3:1 |
| `color.highContrast` | the text colour per mode; `contrast.highMuted` (7) and `highBorder` (3) push muted text and borders. Layered over a palette when the setting is on |
| `color.eink` | one ink on one paper. No tint, a black border, every accent black. Status carries text or an icon, never colour alone |
| `size` | the type scale (phone): `xs` 11, `sm` 13, `md` 14, `lg` 16, `xl` 22, `h3` 17, `h2` 20, `h1` 28, `title` 32 |
| `type.factor` | multiplies `size` per form factor: phone 1, tablet 1, desktop 1, tv 1.3, watch 1, car 1.25. The text-size setting multiplies again (0.85 to 1.5), on type only, never on spacing |
| `type.weight`, `type.line` | body 400, strong 600, heading 700; line height 1.4 (1.2 tight). `lh()` adds room for Indic scripts |
| `space` | a 4-point step; comfortable `space(3)` = 12, compact 9; the page is 1200 wide at most with a gutter of 5 steps |
| `radius` | `sm` 8, `md` 12, `lg` 20, `pill` |
| `elevation` | levels 0 flat, 1 card, 2 raised, 3 sheet |
| `motion` | `fast` 120, `base` 220, `slow` 400 ms (look-set), times `scale` (Settings Speed: slower 1.4, normal 1, faster 0.7); `stagger` 40 ms, `distance` 8 px; `ease` standard/decelerate/accelerate (cubic-bezier) and `spring`; Settings Style gentle (decelerate, soft spring) or snappy (standard, stiff spring) picks `curve` and `spring`; a theme pack may override any; all zero with reduce motion |
| `icon` | `sm` 16, `md` 20, `lg` 24, `xl` 32 |
| `target` | the least pressable size per form factor: 44 phone, tablet, desktop; 48 watch; 56 TV and car. Settings can raise it |
| `breakpoint` | `medium` 600, `expanded` 840 (Material window size classes) |
| `nav` | `rail` 232 (the sidebar), `tab` 56 (the bottom bar), `title` 56 |

In code: `theme.color`, `theme.size`, `theme.space(n)`, `theme.round`, `theme.elevation(n)`, `theme.motion`, `theme.icon`, `theme.minTarget`, `theme.breakpoint`, `theme.nav`. Never a literal.

## Looks (ADR 0061)

A look is one token set under `look.<id>` in `theme.tokens.json`: `classic` (the default, today's), `glass` (Calm glass), `bento` and `spatial` (Spatial cards). Settings > Look & language > Appearance > Look picks one (`utopia:look`, read at start, saved and synced with the language). A set holds the palette overlay per mode, the ambient page, radii, text sizes, type (families, weights, tracking, label case), shadow layers, three surface variants (`card`, `raised`, `glass`: fill, edge, shadow level, blur), the icon tile (radius, gradient, gloss, ring, hard shadow, back layer, glow), motion, the tab bar and sidebar shape, and how an app's colour tints a widget (`accent.widget`).

The renderer reads them through `theme.look` and three pieces: `Panel` (a surface with a variant; blur with `backdrop-filter` on the web and `expo-blur` on a phone, solid when transparency is reduced, high contrast or e-ink is on), `IconTile` (every app icon) and the ambient page (`theme.look.ambient`, a base colour and radial gradients). Nothing names a look: `test/design-language.test.ts` fails on a branch on one, on an incomplete set, and on any text, accent or status colour under 4.5:1 in either mode over the page, a card and a button on a card, and every ambient colour.

To add a look, add a set to the tokens file and its name to `LOOKS` in `theme.ts` and to the words (`appearance.look.<id>`, every language); no component changes.

## One icon set

Material Design Icons (Pictogrammers, Apache-2.0; about 7,000 icons on one 24-point grid), the font `@expo/vector-icons` ships. One function: `glyph(name, size, color)` (`packages/core/glyph.tsx`), the `Icon` and `Glyph` components, `IconBtn`, `Btn icon`, `Row icon`, `Menu` item icons: all call it.

- A name is MDI's: `calendar-month-outline`. Browse them at pictogrammers.com/library/mdi. A model writes them the same way.
- **Outline is the house weight.** Filled (`star`, `heart`, `bell`) only for a selected or on state.
- Older names are read, never written: Material (`edit`, `settings`), `mdi:` prefixes, A2UI's camelCase (`shoppingCart`). `glyphNames.ts` is the one table. An unknown name draws a neutral shape, not nothing.
- Icons are hidden from screen readers; the control that holds one is named by its words.
- **Emoji are a person's own words** (a note, a name they typed, an icon they chose for an app). No shell screen uses one as a mark. In an app, a heading never starts with one, and a short label that starts with one (a camera before "Photo") is drawn as its icon from this set (`emojiGlyphs.ts`); one the table lacks fails the test. Prefer an `Icon`.
- An app's icon is drawn on its colour (`Icon`, `AppIcon`): white mark nudged to 3:1, a rounded square at 28% radius.

## Navigation by size

The renderer and shell read the window (`useWindowClass`) and the platform (`isTV`), never the app. Apps get the class of the width left after the shell sidebar (`useWindowClass`, 232 off a 840+ window); the shell itself decides rail and tabs from the whole window (`useShellClass`).

| Form factor | Utopia's places | Inside an app |
|---|---|---|
| Phone, compact (under 600) | five bottom tabs (Home, Search, Inbox, Discover, Settings) on those screens | header: back, title, overflow menu; sections as a strip along the top that scrolls; one column |
| Tablet, medium (600 to 839) | the sidebar (232): search, Home, apps and folders, then Inbox, Discover, Settings | as the phone's, with two columns where a list asks for them |
| Desktop and web, expanded (840 and up) | the same sidebar; keyboard shortcuts; a pointer menu on right-click | `Tabs` become a column beside the content; lists become tables (ADR 0040) |
| TV | no chrome: a focus grid, the arrow keys and OK; a visible focus ring; targets 56, text x1.3 | the same focus order; every press has an arrow path |
| Watch | one column, one action at a time, a glance (ADR 0033) | the watch shell draws from the same tokens |
| Car | the car platform's templates, large targets, no free text (ADR 0035) | the same tokens |

## Menus

One pattern: `Menu` (`packages/core/ui.tsx`). A thing with more than one action opens it from a long-press, a right-click, the menu key (Shift+F10) or the overflow button (`dots-horizontal`); a sheet from the bottom on a phone, a popover at the pointer elsewhere. Each item has an icon from the set and a word. Destructive items come last, in the danger tone, and ask first. A `Collection` row's `actions` are the same menu; its `primary` action is the tap or the end button.

## App chrome

Start to end: back (or the sidebar), the app's icon and title, then search if the app has it, the one primary action, the overflow menu. The app's accent appears on the primary action, the selected tab and its icon, and nowhere else. Settings for the app live in the overflow menu (`App settings`), never inside the screen.

## What the renderer decides (lane D4)

An app draws meaning; the renderer and the app route place it (`packages/core/chrome.tsx`).

- **One header bar.** An app's top row (its title, a primary button, icon buttons) is lifted into the bar: the primary action beside the ⋯, the other actions in the ⋯ menu. Nothing floats under the bar, and a wide window keeps no empty header space.
- **Sections.** A row of navigation buttons is a bottom bar on a phone (up to five; more show four and "More"), a segmented strip on a tablet, a column beside the content when expanded. Icons come from the app or, failing that, from the words (`SECTION_ICONS`).
- **Rows are the tap.** A row or a card opens on tap, with a chevron (a ripple on Android). There is no per-row "Edit" or "Open" button; the other actions are the long-press and right-click menu, the swipe, and the ⋯ where a pointer is.
- **Inputs.** A search box is a pill with its icon. A label that repeats its placeholder is not drawn (it stays the screen reader name).
- **Copy.** Subtitles joined by " · " drop a zero streak, and "212 of 150 min" reads "212 min · goal 150" (`tidy`).
- **TV.** Every focusable gets the `focus` tokens: a ring, an offset and a lift.

## Every system screen (lane D5)

- The header's back and home are a plain icon (`HeadBtn`), not an outlined circle. A focus ring shows for the keyboard only (`:focus-visible`), never after a tap.
- Buttons in a row wrap; only text-only borderless buttons form the segmented strip. Swatches wrap. A heading is `variant: h3` (bold, the section size); a title with its notes under it sits close.
- Discover: search and the tool buttons share one row (file, link, scan and tools are icon-only, named for screen readers); search matches an app's name and description only, never its category; a pack's mark is an icon, Tools are a button beside Scan and not a category chip, a category shows its count only while searching. Create lists no counts.
- Settings is three levels (`docs/design/settings.md`).
- `scripts/design-shots.mts --all-system` (in `handtools/` of the `tools` branch) shoots every system screen at phone, tablet and desktop, light and dark, into `review/design-d5/`.

## States

| State | Shows |
|---|---|
| Empty | an icon, one sentence that says why and what to do, one action (`Empty`; a list's `empty`, which names the filters in force) |
| Loading | what is already there, plus a thin progress line; never a blank screen and never a spinner over content. A list that is slow keeps its rows |
| Error | a `Banner` where it happened, with the way to try again. A field's error is text under the field |
| Offline | a quiet banner that says what still works. The app does not stop (ADR 0003) |
| Done | a toast, with Undo when it took something away |

## Edge cases

| Case | What happens |
|---|---|
| Long text | one line truncates with an ellipsis in rows and chips; body text wraps; nothing widens a row |
| Right-to-left (Arabic) | the layout mirrors from the saved language (`I18nManager`, `dir`); start and end, not left and right; arrows and chevrons flip |
| Indic scripts | `lh()` raises the line height so matras are not clipped; fonts fall back to the system's |
| Large text | type scales to 1.5x; rows grow and wrap; spacing does not scale |
| High contrast | text, muted text and borders at 7:1, 7:1 and 3:1 |
| Reduce motion | every motion token is 0; nothing slides or scales |
| E-ink | one ink, no tints, no motion, target 48 |
| Offline | local data; nothing waits on the network |
| 0, 1, 10,000 items | empty state; a single row with no divider; a virtualised list (rows near the screen render) |

## Adding to the language

A new colour, size or icon size goes in the tokens file (and its test), never into a component. A new mark is an MDI name. A pattern a second app needs becomes a component in the renderer with a spec entry (ADR 0040 is the model), not a style in an app.

- A page's icon-only "…" (a `Modal` whose trigger is an icon button) is listed in the shell ⋯ menu, not drawn a second time on the page (R89; `PublishMenu` in renderer/chrome.tsx).

## Default layout rules (SIMPLE1)

One scroll container per screen (never the document and an inner scroller together), no text past the viewport edge at 390, 844x390 and 1440, one column on Home, and grid cells of equal width. `test/e2e/use.spec.ts` (`SIMPLE1:`) checks the first two; its `KNOWN` set lists the sizes that still fail until the core diffs in `docs/roadmap/reports/SIMPLE1.md` land.

LAYOUT2: the renderer no longer groups an expanded root Column's sections side by side (one column, ADR 0089); a Row with `columns` is full width so equal cells share the whole row. `KNOWN` now holds only the landscape (844x390) double scroll, a shell-frame fault.
