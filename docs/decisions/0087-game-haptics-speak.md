# ADR 0087: Game haptics and speech cues

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity: primitive
- Date: 2026-12-17

## Context

ADR 0083 fixed the `haptic` and `speak` op arguments. A game could only play tones; a hit or a win could not buzz the phone or be spoken.

## Decision

A game sound entry may also carry `haptic` (a kind or a pattern of ms) and `speak` (text, or `{text, lang, rate, pitch}`). When a rule plays that sound, the game view runs the matching ops through `native()` (loaded on first use, so the renderer still imports no expo module). `cueOps()` in `src/renderer/game.tsx` turns an entry into ops and drops invalid ones. The `haptic` op now honours `kind` and `pattern`; with no args it keeps the old light tap. No engine or validator change: an entry still needs `hz` or `uri`.

## Consequences

- Web and unsupported devices ignore a failed cue; the game goes on.
- Additive; backward compatibility kept.
