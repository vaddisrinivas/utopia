# ADR 0212: a theme pack may bring its own page, shadows, icon tile and type

- Status: Accepted 2026-12-28
- Date: 2026-12-28
- Replaces: the point "A theme pack per look" under Alternatives considered in [ADR 0061](0061-three-looks.md). The rest of 0061 stands.

## Context
ADR 0061 kept packs to colour, radius, density and font. It gave two reasons: a pack could not carry blur, shadows, icon tiles or type tracking, and packs are installed by a person, so one must not turn blur on.

On 28 December 2026 the owner asked for "another to write more crazy themes?". Utopia now brings twelve packs (`catalog/themes.json`). With colours, corners and a font alone they differ less than their ideas do: no sunset on the page, no glow, no printed shadow. The renderer already draws all of that from a look's tokens (`packages/ui/panel.tsx`, `theme.look` in `packages/theme/theme.ts`).

## Decision
A theme pack may have a `look` block with four optional parts, in the fields the built-in looks have:

- `ambient.<light|dark>.layers`: up to six radial gradients (`x y rx ry stop color`), drawn over the pack's own `bg`.
- `elevation.<light|dark>.<1|2>`: up to six shadow layers (`x y blur spread color inset`) for a card (1) and a raised sheet (2). A pack with shadows lifts cards, which lie flat in most looks.
- `icon`: the tile's `radius gradient lift gloss ring hard layer glow`.
- `type`: `weight`, `tracking` and `label.upper`.

They are laid over the look the person chose. Everything else stays that look's. A pack still cannot set blur, see-through surfaces, navigation or sizes: any other name in the block is refused.

## Why
- Both old reasons are met. The parts are plain data the renderer already reads, and blur stays out because its part (`surface`) is not one of the four.
- One set of drawing code serves looks and packs, so no component changes and no frozen file is touched.

What keeps a pack safe and readable:

- Each number has a least and a most value, each colour is `#rrggbb`, and each list has at most six entries. `themePackProblems` says what is wrong before a pack is installed.
- The pack's text must reach 4.5:1 on the page wherever its gradients mix. The check takes the lowest and the highest value of each colour channel over the page and its gradients; no mix can leave those bounds. Text whose lightness lies between the two is refused too, because some mix would match it. A mode with gradients must bring its own `bg`, `surface`, `raised` and `text`.
- `test/themes.test.ts` holds the packs Utopia brings to more: every word colour 4.5:1 and every edge 3:1 at the darkest and the lightest point of the page as drawn, over all five looks, in light and dark, and the mark on an icon tile 3:1.
- High contrast, e-ink and reduced transparency on the web leave the whole block out.

## Alternatives considered
1. A sixth, seventh and further built-in look per theme: each is about a thousand lines in the tokens file, which loads at start.
2. A pack names one of the five looks to sit on: small, but five looks are still five, and it would override the look the person chose.
3. Free CSS in a pack: works only on the web and cannot be checked.

## Consequences
- The format only grows. 2.8.10 ignores the block: with it and without it, 2.8.10 draws the same theme, and it keeps the block untouched when it saves its packs. That was tried with the code of 2.8.10 for all twelve packs, five looks and both modes.
- A pack is checked when it is installed and stays on that device: sync and backup don't carry packs. 2.8.10 does not check the `look` block, so one it installed may not fit once Utopia is updated. Its shape is therefore checked again at start, and a block that does not fit is left out whole.
- A lit edge or gloss on an icon tile takes the white mark on it under 3:1, so the packs Utopia brings use flat tiles.
- Border width and the shape of buttons are not tokens. A shadow with only `spread` gives a card a thicker edge; buttons stay pills.
