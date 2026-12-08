# Accessibility (U5)

Three settings, built on U1's token pattern: each is its own `localStorage` key, read synchronously as the first screen loads, so there is no flash and a change simply reloads the app (a page reload on the web). Section lives at `src/shell/settings/accessibility.tsx` (category **You**).

## Keys (src/renderer/theme.ts)

| Key | Values | Default | Effect |
|---|---|---|---|
| `utopia:textScale` | `small` `default` `large` `larger` `largest` | `default` | Multiplies every text size (0.85 / 1 / 1.15 / 1.3 / 1.5). Spacing is untouched. |
| `utopia:highContrast` | `on` / anything else | off | Firms up text, muted text and borders over the current palette. |
| `utopia:reduceMotion` | `on` `off` `system` | `system` | Forces reduced motion on/off, or follows the OS. |

## Text scale

`scaleFactor(pickScale(...))` multiplies the five base sizes (`theme.size`) and the app-renderer sizes (`theme.font`). Scaling the tokens scales the whole shell and all A2UI apps, because both draw every `fontSize` from these tokens (enforced by `test/style.test.ts`, which also keeps `theme.size` at exactly five keys). The home clock (`fontSize: 44`, the one allowed raw size) does not scale — intentional.

## High contrast

`boostContrast(palette, mode)` is layered over the palette **only when on**, so with it off `theme.color` is byte-for-byte the palette (the appearance accent is the only other overlay). It:
- sets text to the pure extreme (`#ffffff` dark / `#000000` light),
- lifts muted text to 7:1 against `bg` (hue kept, via `readable`),
- lifts borders to 3:1 against `surface` (otherwise ~1.3:1 and nearly invisible).

Accent resolution (`resolveAccent`) is unchanged; accents already clear 4.5:1.

## Reduce motion

`renderer/motion.ts` `useReduceMotion()` already read the OS preference via `AccessibilityInfo` (and `prefers-reduced-motion` on web). It now reads the saved choice first: `on`/`off` override the OS, `system` (default) follows it. Every animated kit part consults this one hook — the `Sheet` fade (`ui.tsx`), the auto-advancing carousel and marquee, Lottie autoplay/loop, and Confetti (`kit.tsx`, `basicCatalog.tsx`, `app/index.tsx`) — so the setting reaches all of them at once. The choice is read synchronously and a change reloads the app, so the value is current on next render.

## Tests

`test/accessibility.test.tsx`: text-scale fallback + ordered multipliers; high-contrast flag + that `boostContrast` raises contrast for text/muted/border in both modes (hue-preserving, six-digit hex); the reduce-motion gate (choice wins over the OS, `system` follows `reduceMotionChanged`).

## Visual check

Headless Playwright (`chromium`), Settings › Accessibility, at 390×844 and 1440×900, light and dark, including large text + high contrast. Screenshots are an orchestrator artifact (not committed); see the task report. No page errors.
