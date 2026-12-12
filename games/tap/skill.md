# Writing a Tap game

A game is one JSON file in `games/tap/games/<id>.tap.json`, checked by `game.tap` (`games/tap/schema.ts`). Copy the closest shipped game, change the numbers.

1. Pick a `mode`: stack, beat, flap, helix, lanes, gate, swing, drop. Set `input.kind` to match (tap for stack, flap, helix, gate; lanes for beat, lanes; hold for swing, drop).
2. Set `lives`, `speed {start, max, ramp}` (max at least start), `scoring {hit, perfect?, combo?}`.
3. Tune `play`: only the numbers that mode knows. Unknown keys are rejected.
4. `sound {wave, root, scale}`, and `theme.dark` (and `theme.light` with the same number of `colors`): `#rrggbb` only.
5. `text.how` is one line; `text.rules` are the short bullets.
6. Run `npx vitest run games/tap`: a bot must score, and an idle player must lose. Add the file to `contracts/goldens/game.tap/1.0.0/` (same name without `.tap`).

No code, no expressions. A mechanic the modes cannot do needs a new mode in `src/modes/`, as a code change.
