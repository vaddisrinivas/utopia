# Adding things

Back to the [contributor guide](index.md). First ask whether it should exist: prefer a library, and prefer config or an existing op over new code ([why](../decisions/0009-libraries-over-handwritten-code.md)).

Every addition ends the same way: describe it in `docs/reference-text.yaml`, run `npm run docs` (it regenerates `docs/reference/*.md` and the in-app bundle), then `npm run check`.

## A component

1. Add its name to `UTOPIA_COMPONENTS` or `KIT_COMPONENTS` in `packages/spec/src/format.ts`. The schema test fails until the JSON Schema and the code agree, so update `packages/spec/utopia-v1.schema.json` too.
2. Write the presenter in `src/renderer/` (`utopiaCatalog.tsx` for Utopia's own, `kit.tsx` for a library-backed one). Keep it a few lines over a library where you can.
3. Add a line under `components:` in `docs/reference-text.yaml`.
4. Use it in an app (the showcase app, `apps/showcase.utopia.json`, uses every kit component) so `test/apps.test.tsx` renders it.
5. Think about accessibility: a button with only an icon needs a label, and `lint()` warns about it.

## An op (an action step)

Ops are the fixed set that actions run (`set`, `add`, `inc`, `if`, `each`, and others). Add one only when no combination works.

1. Add it to `OPS` (and `DATA_OPS` if it edits data) in `packages/spec/src/format.ts`, and to the schema.
2. Implement it in `src/utopia/runtime.ts` next to the others.
3. Describe it under `ops:` in `docs/reference-text.yaml`.
4. Test it in the runtime tests; ops nested over the limit are rejected by `check()`.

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
