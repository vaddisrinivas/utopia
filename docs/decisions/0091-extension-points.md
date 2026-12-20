# ADR 0091: Extension points outside core

- Status: Accepted (owner, chat 2026-12-17: "ok for 1,3 do now")
- Date: 2026-12-17

## Context

Since v2.7.0 lanes edited core (src/renderer, src/app) for needs that were data or extension code: R95 added `only: phone|wide`, R96 added form.tsx, R92 a dropdown, demo row, max-width and desktop grid, R94 changed richtext.tsx, MOT1 needs theme knobs, WID1 could not change the fixed 96px embed cell or make a tile tappable without a nested Button.

## Best-known approach

Plugin slots / component registries (React Native: a name to component map; Expo config plugins; VS Code contribution points) plus design tokens (W3C DTCG, Material and Fluent tokens) for sizes. Ours is the same, built on what exists: the renderer catalog's `components` map is the registry (`RendererCatalog`, Surface.tsx); `theme.tokens.json` is the token file `theme.ts` already reads; `packages/native/registry.ts` stays the registry for device ops only (a different thing: ops, not components).

## Decision

1. `packages/kit/registry.ts`: `defineComponent({name, doc, props (JSON Schema), render})` and `defineLayout({name, kind, match, render})`. `packages/kit/index.ts` imports each file in `components/`. utopiaCatalog spreads `renderers()` after its built-ins; Row/Column ask `layoutFor` first.
2. Generic props handled in `withMotion` (animate.tsx) and Surface `style`: `when {minWidth, maxWidth, platform}` (replaces `only`, which still works), `maxWidth`, `gap` (steps), `align` (start|center|end|stretch), `onPress` (any container is a button).
3. Sizes are tokens: `space.cell` (embed cell), `space.form` (form column), read as `theme.page.cell` / `theme.page.form`; a theme pack overrides them.
4. Proof: the add/edit form moved from src/renderer/form.tsx to packages/kit/components/form.tsx; behaviour and goldens unchanged.

## Consequences

- Lanes add components, layouts and sizes in packages/kit and the tokens file; core changes only for a new primitive (commit says `necessity: primitive`).
- A kit component still needs its entry in language.yaml for apps to name it (validation, docs); the registry supplies the renderer. Generating that entry from the registry schema is the next step.
- `only` stays (backward compatible); `when` is the documented form.
