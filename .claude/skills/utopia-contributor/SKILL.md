---
name: utopia-contributor
description: "Use when the person asks you to change Utopia's own code or repo: add a component, op, native op, shell command, assistant tool or Settings section; fix a bug in the shell, renderer, runtime or runner; add or change tests; add an app to apps/."
layer: contributor
index: change Utopia's own code: codebase map, where to add things, tests, conventions
---

# Utopia, changing the codebase (layer 3 of 4)

Utopia is an Expo / React Native app (expo-router) that runs apps defined as data. Work in a git worktree or branch, never on the owner's main checkout. Read `AGENTS.md` (Expo changes fast: check versioned docs before touching Expo or RN APIs) and `CONTRIBUTING.md` first.

## Conventions

- Least code. Prefer a maintained library over handwritten code; prefer config and styling over new code; reuse an existing module before adding one. Research and plan before building.
- Never delete or rewrite others' work without being asked; do not remove files or tests to make something pass. Ask before any deletion.
- `ios/` and `android/` are generated (never edit); native behaviour goes in `app.json` and config plugins (`plugins/`). Add native deps with `npx expo install <pkg>`.
- A new feature gets a test in `test/`. A new Settings section, connector, native op, op, component, permission or trigger needs a line in `docs/reference-text.yaml` (the docs script throws until it has one).
- Comments explain why, in the file's own voice; keep the file header comment true.
- No keys, tokens, client ids, `.utopia-key` or personal data in the repo. No hardcoded brand: the app's name, id, scheme and domain come from `brand.json` (`npm run brand:check`).
- Commit on your branch with a clear message; never push or tag (that is the maintainer layer).

## Map

- `packages/a2ui/`: A2UI v1.0 protocol core, no React (types, processor, JSON Pointer, expressions, basic functions `functions.ts`).
- `packages/core/`: `Surface.tsx` / `AppView.tsx` draw a screen; `packages/kit/catalog/` (`basicCatalog.tsx`, `utopiaCatalog.tsx`: Stat, Chart, Progress, Board) and `packages/kit/components/standard.tsx` (the `KIT` map of kit components).
- `packages/runtime/` (the app format and check `package.ts`: `check()`, `lint()`; the runtime `runtime.ts`: ops, computed, data; `registry.ts`, `runlink.ts`, `perms.ts`), `packages/device/` (the library and device bridge `device.ts`, home, folders of apps, modes, solo, platform), `packages/runtime/session/` (`sync.ts`, `crdt.ts`), `packages/sync/` (`folder.ts`, backups, clouds), `packages/spec/sign.ts`, `packages/ai/` (`ai.ts`, `agent.ts`, `freehand.ts`, `skills.ts`, `brain.ts`), `packages/blocks/` (the pure halves of the renderer's blocks: calendar, grid, timeline, draw, scene3d, game), `packages/net/` (the one wrapped `fetch`), `packages/capabilities/` (the building-block manifests). This was `src/utopia`.
- `packages/spec/`: `@utopia/spec`: the format constants (`packages/spec/src/format.ts`: OPS, PERMISSIONS, LIMITS, KEYS, component lists), the JSON Schema `utopia-v1.schema.json`, and the `utopia-check` CLI (`bin/utopia-check.mts`).
- `packages/native/`: device features. `registry.ts` holds `natives` (op to handler) and `NATIVE` (op to permission); one file per area (`device.ts`, `files.ts`, `health.ts`, `ble.ts`, ...), `.web.ts(x)` siblings for the browser.
- `packages/runner/`: headless runner, workflows (`flows.ts`), schedule, MCP server (`packages/ai/mcp.ts`, `mcpHttp.ts`, `mcpStdio.ts`), webhooks, push.
- `packages/tools/`: the tools' list, catalog and host (`kit.ts` is the Tool shape; `register.ts` plugs them in); their source lives on the `tools` branch (`npm run tools:dev` lays it over a checkout), and each family is fetched on first use (`packages/runtime/toolload.ts`).
- `packages/runtime/connectors.ts`, `packages/import` (Notion, Keep, Todoist, CSV, Apple), `packages/forge` (spec to app), `packages/drime`.
- `src/shell/`: shell UI. `commands.ts` is the one registry of everything a person can do by hand; `settings/` (one file per section, `catalog.ts` has `SECTION_META`), `docs/` (the in-app Help: `help.ts`, generated `content.gen.ts`), `create/`, `blocks/`.
- **Core is frozen** (ADR 0059): `packages/core`, `packages/a2ui`, `src/app` (boot and routes), `packages/util/brand*.ts`, `scripts/profile.ts` and `packages/native/registry.ts`. New features are JSON apps (`apps/`, `apps/system/` for the shell's own screens, navigation included: `apps/system/nav.utopia.json`) or packages, never core. A core change needs an Accepted ADR named `ADR NNNN` in the commit message or PR body; `npm run core-guard` checks it.
- `src/app/`: expo-router screens (home, app, create, chat, settings, discover, inbox, data, ...).
- `apps/`: every app, one `*.utopia.json` each; `specs/*.jsonl` forge into apps (`npm run forge`). `desktop/mac/`: the Swift Mac shell. `scripts/`: forge, publish, relay, checks, device runs.
- Tools run by hand, each explained at the top of its file in `scripts/`: `ai-eval.mts` (models compared at building apps), `demo-tracks.mts` and `blocks-page.mts` (write generated files).

## Where to add things

- Kit component: render in `packages/kit/components/standard.tsx` and add it to `KIT`; add the name to `KIT_COMPONENTS` in `packages/spec/src/format.ts`; add a description in `docs/reference-text.yaml`; use it in an app so `test/apps.[0-9].test.tsx` renders it.
- Op (action step): add to `OPS` and `KEYS` in `packages/spec/src/format.ts`, implement in `packages/runtime/runtime.ts`, teach `check()` in `packages/runtime/package.ts` if it takes paths, describe it in `docs/reference-text.yaml`, and mirror it in `packages/spec/utopia-v1.schema.json`.
- Native op: register the handler in `packages/native/*` via `natives`, give its permission in `NATIVE` (`null` = none), web fallback if the browser can do it; add a permission only if a new class of access is needed (`PERMISSIONS` + consent text + docs).
- Shell command (everything a person does by hand, so the assistant, voice and links get it): add one object to `COMMANDS` in `src/shell/commands.ts` (`id`, `title`, `about`, `params`, `destructive` for anything that takes something away, `run`). `test/commands.test.ts` checks every state-changing shell call is a command or explained in its MANUAL map.
- Assistant tool: in `tools()` in `packages/ai/agent.ts` (`tool({description, inputSchema, needsApproval, execute})`); add to `CORE` only if it must be offered on every request. The lean one-tool assistant is `leanTools()` in `packages/ai/freehand.ts`.
- Assistant skill text: edit `docs/skills/<layer>.md`, then `npm run docs` to regenerate `packages/ai/skills.gen.ts`; `.claude/skills/` copies come from the same script.
- Settings section: component in `src/shell/settings/`, entry in `SECTION_META`, a `HELP` entry in `src/shell/docs/help.ts` pointing at a guide page (`test/docs.test.ts` enforces it).
- Docs: guide pages are hand-written (`docs/guide/*.md`, frontmatter `title`, `summary`); `docs/reference/*.md` and the bundle are generated by `npm run docs` (`scripts/docs-ref.mts`), never hand-edited. Another lane may be moving docs into layer folders: follow the paths in the tree you are on.
- App: `apps/<id>.utopia.json` (see the developer skill), or a spec line in `specs/` then `npx tsx scripts/forge.mts specs/<file>.jsonl`.

## Test and check commands

- `npx vitest run` (all, about 160 files; 20 s timeout), `npx vitest run test/<file>` (one), `APPS=<id> npx vitest run test/apps.[0-9].test.tsx` (one app), `npm run golden` / `npm run golden:update` (renderer snapshots; update only on intended change).
- `npx tsc --noEmit` (`npm run typecheck`), `npm run lint` (expo lint), `npm run knip` (unused code), `npm run brand:check`, `npm run check` (typecheck + lint + tests).
- `npm run check-app -- <file|dir>` (the app checker), `npm run docs` (regenerate reference and bundles; `test/docs.test.ts` fails when stale), `npm run catalog` (publish apps to `public/catalog` and docs).
- Browser: `npm run web`; end-to-end `npm run e2e` (Playwright against a local build; see `.github/workflows/ci.yml`).
- After code changes also refresh the graph if the repo's CLAUDE.md asks (graphify).

## Pitfalls

- Tests mock native modules (`vi.mock("expo-router")`, `vi.doMock("expo-camera", ...)`); copy the header of `test/agent.test.ts` or `test/commands.test.ts` for assistant tests.
- `*.gen.ts` files are generated: change the source and run the script.
- Keep prompt text and tool descriptions short: they cost tokens on every request.
- Before declaring done: tsc, lint and the full vitest run, all green.
- Every word a person sees goes through `w("English {x}", { x })` (`src/shell/strings/localize.ts`; in `packages` use `./say`); app names through `nm(pkg)`. Add the English to `src/shell/strings/words/more.json` and a translation to te, hi, mr, kn, ta (`test/untranslated.test.ts` fails otherwise). Dates and times: `ago` from `src/shell/strings`, never bare `toLocaleString()`. No `w()` at module level (the language is frozen at import): use a function.
