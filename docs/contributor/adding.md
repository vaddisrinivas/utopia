# Adding things

Back to the [contributor guide](index.md). First ask whether it should exist: prefer a library, and prefer config or an existing op over new code ([why](../decisions/0009-libraries-over-handwritten-code.md)).

Every other addition ends the same way: describe it in `docs/reference-text.yaml`, run `npm run docs` (it regenerates `docs/reference/*.md` and the in-app bundle), then `npm run check`.

## A component (or an op): one definition, one handler

The Utopia and kit components and the ops are defined once, in [`packages/spec/language.yaml`](../../packages/spec/language.yaml). Types, the check() key list, the JSON Schema (with the editor hovers), the reference pages and the AI skill's list are generated from it, and `test/language.test.ts` fails while a generated file is stale.

**A component**
1. One entry under `components:` in `language.yaml`: `group` (`utopia` or `kit`) and `doc`.
2. The handler: the presenter in `packages/core/` (`utopiaCatalog.tsx` for Utopia's own, `kit.tsx` for a library-backed one), a few lines over a library where you can.
3. `npm run docs` (generates; then `npm run check`). Use it in the showcase app so `test/apps.test.tsx` renders it. A button with only an icon needs a label; `lint()` warns.

**An op** (an action step; add one only when no combination works)
1. One entry under `ops:` in `language.yaml`: `doc`, `target` (the schema of its own key), `props` (its other keys, as schema), `required`, and `data: true` if a migration may use it.
2. The handler: implement it in `packages/runtime/runtime.ts` next to the others. Rules that need the whole app (a valid reference, a permission) stay explicit in `check()`.
3. `npm run docs`, then a runtime test.

Basic A2UI components (Text, Row, Button…) are the A2UI spec's: describe them under `components:` in `docs/reference-text.yaml`.

## A component without touching core (ADR 0091)

Anything that is not a new primitive goes in `packages/kit/`, never in `packages/core/`.

1. `packages/kit/components/hello.tsx`:
   ```tsx
   import { Text } from "react-native";
   import { defineComponent } from "../registry";
   defineComponent({ name: "Hello", doc: "Says hello to `who`.", props: { type: "object", properties: { who: { type: "string" } } }, render: ({ def, node }) => <Text>{`hello ${node.string(def.who)}`}</Text> });
   ```
2. One line in `packages/kit/index.ts`: `import "./components/hello";`
3. `packages/kit/components/Hello.component.json`: `{"name": "Hello", "doc": "...", "props": <the same JSON Schema>}`. No `language.yaml` edit: `npx tsx scripts/language.mts` (or `npm run docs`) adds it to the types, check() and `ui.catalog.json` (`x-utopia-props`).
4. A layout that takes over a Row or Column uses `defineLayout({ name, kind: "Column", match, render })` (see `components/form.tsx`).
5. Sizes are tokens in `packages/spec/v2/theme.tokens.json`, read as `theme.page.*`; never a number in a component.
6. Any component takes `when` ({minWidth, maxWidth, platform}), `maxWidth`, `gap`, `align` and `onPress` as data. `test/extensionPoints.test.tsx` runs this example.

## A component without touching core (ADR 0091)

Anything that is not a new primitive goes in `packages/kit/`, never in `packages/core/`.

1. `packages/kit/components/hello.tsx`:
   ```tsx
   import { Text } from "react-native";
   import { defineComponent } from "../registry";
   defineComponent({ name: "Hello", doc: "Says hello to `who`.", props: { type: "object", properties: { who: { type: "string" } } }, render: ({ def, node }) => <Text>{`hello ${node.string(def.who)}`}</Text> });
   ```
2. One line in `packages/kit/index.ts`: `import "./components/hello";`
3. `packages/kit/components/Hello.component.json`: `{"name": "Hello", "doc": "...", "props": <the same JSON Schema>}`. No `language.yaml` edit: `npx tsx scripts/language.mts` (or `npm run docs`) adds it to the types, check() and `ui.catalog.json` (`x-utopia-props`).
4. A layout that takes over a Row or Column uses `defineLayout({ name, kind: "Column", match, render })` (see `components/form.tsx`).
5. Sizes are tokens in `packages/spec/v2/theme.tokens.json`, read as `theme.page.*`; never a number in a component.
6. Any component takes `when` ({minWidth, maxWidth, platform}), `maxWidth`, `gap`, `align` and `onPress` as data. `test/extensionPoints.test.tsx` runs this example.

## Adding a building block

A block that is more than one component (a game kit, AR, 3D) is one folder, [`packages/capabilities/<name>/`](../../packages/capabilities/types.ts) ([why](../decisions/0025-capability-manifests.md)). Copy `packages/capabilities/ar/`.
1. `manifest.ts`: `defineCapability({ name, order?, components, renderer?, permissions?, screenNatives?, gate?, build?, skill?, fallback, targets })`. Per component: `doc` (reference and skill text), `prompt` (the assistant's line), `after` (its place in the list), `canvas`, `permission`, `noRefs`, and `check` (what is wrong with one of its components, each as a sentence with its fix). `renderer` names the module and export holding `{ Component: renderer }`; keep its start cheap and load the engine lazily inside it.
2. `skill.md`: its section of the developer skill (examples in it must pass `utopia-check`; `test/skills.test.ts` runs them).
3. `targets`: the `devices` it runs on (leave out for everywhere), the `input` it uses (a function may read the component, as `Game` does for its bindings), and a one-line `fallback` for where it can't run. These give an app its `utopia.targets` when it sets none.
4. `npx tsx scripts/language.mts && npx tsx scripts/skills.mts` (or `npm run docs`). That writes the component list, permission and screen lists, the schema's permission list, the registry and the renderer spread. Never edit `*.gen.ts`.
5. Still by hand: a native op's own module and its line in `packages/native/catalog.ts`, the plugin entry in `app.json`, the reference text for a native or permission in `docs/reference-text.yaml`, and a contract if it has one. Then `npm run contracts:check`.

Blocks not yet in a folder still live in `language.yaml`, `prompt.ts` and `packages/core/`; both styles work together.

## A native op (a device feature)

1. Register it with `defineNative(kind, { permission, run, available })` in `packages/native/`. `NATIVE` (op to permission) is derived from the registry.
2. If it is a new permission, add it to `PERMISSIONS` and the schema, and describe it under `permissions:` in `docs/reference-text.yaml`.
3. `available()` should say why it cannot run here (for example "Bluetooth isn't available here"). Web and Windows get the same honesty: [What works where](../guide/devices.md).
4. On the Mac, add an op in `desktop/mac/ops/*.swift` through the registry; the shell does not change ([ADR 0007](../decisions/0007-swift-mac-shell.md)).
5. Describe it under `natives:` in the yaml. `test/docs.test.ts` fails until every native op and permission is in the reference.

## A tool

1. Add the tool in `packages/tools/` as glue over a maintained library (call CyberChef operations directly where you can). Keep ids stable: apps reference them.
2. Include tests with known-correct outputs (see `test/tools-*.test.ts` and `test/toolHarness.ts`).
3. Run `npx tsx scripts/tools-list.mts` to rewrite `packages/tools/list.json`; `test/tools.test.ts` fails while it is stale.
4. New tool dependencies go on the `tools` branch and must pass its `npx tsx scripts/tools-licences.mts` ([dependency policy](../maintainer/dependencies.md)).

## A Settings section

Settings sections are A2UI packages under `apps/system`, listed in `src/shell/settings/catalog.ts`. Each section needs a Help page: add it to `src/shell/docs/help.ts` (`HELP`), pointing at a page in `docs/guide/`. `test/docs.test.ts` fails otherwise.

## A connector or a workflow trigger

Connectors are MCP servers the user adds; the catalogue of known ones is `packages/connectors/index.ts`. A trigger lives in `packages/runner/flows.ts`. Both must appear in the guide (`docs/guide/connectors.md`, `docs/guide/workflows.md`) and the yaml.

## An app

One file: `apps/<id>.utopia.json`, or one line in `specs/` for forge. See [CONTRIBUTING.md](../../CONTRIBUTING.md) and the [developer guide](../developer/index.md).

## A decision record

Big choice? Copy a record in [decisions](../decisions/index.md) and add a row.

## Errors a person reads

Throw `new UserError("That address said {status}", { status })` (packages/util/say.ts), never a template literal. The shell shows it with `said(e)` (src/shell/strings/localize.ts), which renders it through `w()`; add the English to `words/en.json` and run `scripts/gen-words.mts`. Other errors show their own first line, never a stock sentence that hides the cause.

`scripts/error-taxonomy.mts` counts the error sites that hide their cause (raw `throw new Error("sentence")`, a `catch` that swaps the caught error for a fixed sentence, a regex that folds several causes into one) into `docs/error-taxonomy.json`. `test/error-taxonomy.test.ts` fails on any new one, with file:line. Fix it with `UserError`, or mark an internal error `// error-ok: <reason>`. When you convert sites, run `node scripts/error-taxonomy.mts --write` so the baseline shrinks.

## App graph

`node scripts/app-graph.mjs` lists apps nothing else names (dead) and groups of apps with the same data-model keys and action names (fold candidates); it changes nothing. A group is only a candidate: fold two apps only when their variants differ in wording and seed rows alone (same family, same fields). Name the old id in the survivor's `"replaces"` in `catalog/variants/<family>/<id>.json`, delete the old variant and app, and run `npx tsx scripts/families.mts --generate --only=<id>`; saved data, grants and links move to the survivor. Apps with a `specs/apps/` file are pinned in `test/golden/levels.json`, so folding one needs the owner's golden edit. `test/contract-kit.test.ts` runs check, install-keeps-rows, first-open, offline and version over every app.
