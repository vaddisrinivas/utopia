# ADR 0061: Three looks as token sets: Calm glass, Bento, Spatial cards

- Status: Accepted (owner, 2026-12-14: "this is wild and crazy, now we are talking, go build it that is just pure awesome!")
- Date: 2026-12-14
- Amended by: [ADR 0212](0212-a-theme-pack-may-dress-the-look.md) (a theme pack may bring page gradients, shadows, the icon tile and type)

## Context

The owner reviewed three mockups (`review/directions/`, one CSS token block per look) and approved all three: **Calm glass** (translucent, blurred, soft ambient colour, light numerals), **Bento** (flat tinted tiles, heavy numerals, mono labels, lime accent in dark, hard-shadow icons) and **Spatial cards** (rounded type, big radii, layered icon tiles, drifting blobs, gradient accents). [ADR 0053](0053-one-design-language.md) already put the whole look in `packages/spec/v2/theme.tokens.json` and the renderer, so a look is a change of data. Core is frozen ([ADR 0059](0059-core-freeze.md)); the generic capabilities these looks need are a core change, authorised here.

## Decision

1. **A look is a token set, data only.** `theme.tokens.json` gets a `look` group with four sets: `classic` (today's, the default), `glass`, `bento`, `spatial`. Each set carries: palette overlays per mode (`bg`, `surface`, `raised`, `border`, `edge`, `text`, `muted`, `accent`, `accentText`, `accentSoft`, `scrim`, `solidSurface`, `solidRaised`, tab-bar colours), the ambient background (a base and radial gradient layers per mode), radii (`sm md lg widget`), type (families, weights, tracking, numerals, label case), text sizes, elevation as shadow layers per mode, three surface variants (`card`, `raised`, `glass`: fill, border, shadow level, blur), the icon tile style (radius, gradient, gloss, ring, hard shadow, back layer, glow), motion (durations, easing, wiggle), the navigation shape (inset, radius) and how an app's accent is used on a widget (`surface`, `mix`, `tint`).
2. **The renderer reads tokens, never a look's name.** `theme.look` exposes the resolved set; components ask for `surface("card")`, `theme.ambient`, `theme.type`, `theme.iconTile`, never `look === "bento"`. `test/design-language.test.ts` fails on a look branch in code, on an incomplete set, and on a text or accent pair under AA in either mode of any look (computed from the tokens, with translucent surfaces composited over the base and the ambient colours).
3. **Generic capabilities added to the renderer** (not look-specific): a `Surface` with variants (card, raised, glass) that draws a translucent fill with backdrop blur (CSS `backdrop-filter` on the web, `expo-blur` on iOS and Android, both already dependencies) and a solid fallback; an ambient background applied from the root; gradient fills; multi-layer shadows (`boxShadow`); the icon tile from icon tokens; weights, tracking and numerals from type tokens.
4. **Accessibility wins over a look.** Reduced transparency (the OS setting), high contrast and e-ink turn blur, translucency and the ambient layer off and use the solid colours; reduced motion zeroes the look's motion and wiggle. Contrast is AA in light and dark for every look.
5. **Selection.** `utopia:look` (`classic`, `glass`, `bento`, `spatial`), read once at start like the other appearance keys, in Settings > Look & language > Appearance as "Look" with live thumbnails, saved and synced with the other settings, resettable with Appearance. The look applies to the shell and every app, so Home (a widget page, lane W3) picks it up with no change.

## Why

- Looks are the one thing the owner wants to change often and never per app; as data they cost a token set, not a code path per look.
- The mockups differ in values (colour, radius, weight, blur, shadow, icon shape), not in structure, so one set of capabilities covers all three.
- A test, not a review, keeps it that way.

## Alternatives considered

- **A theme pack per look.** Packs are colour, radius, density and font only; they cannot carry blur, shadows, icon tiles or type tracking, and are user-installable (a pack must not turn blur on).
- **A component variant per look** (`BentoCard`). Rejected: code per look, and the first look added later costs the same again.
- **CSS only on the web.** The phone and Mac shells need the same look; `expo-blur` and `expo-linear-gradient` are already shipped.

## Consequences

- `src/renderer` and `src/app/_layout.tsx` change (ADR 0061 is named in each commit).
- The Money screen, Settings and every app change in all looks without edits to app files; a widget's per-app tint follows `accent.widget` when W3's widgets draw it.
- Layout shape differences in the mockups that are not tokens (Bento's slim icon rail, Spatial's bottom dock on desktop) stay a follow-up in `apps/system/nav.utopia.json`; the sidebar and tab bar take each look's surface, inset and radius from tokens now.
- The Android blur needs a `BlurTargetView` around the screen; until then Android draws the tint, solid, as `Glass` does today.
- Reversing this needs a new ADR.
