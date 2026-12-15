# ADR 0048: One definition of the app format, one published address

- Status: Proposed
- Date: 2026-12-14

## Context

The app format is described in several hand-kept places: `packages/spec/v2/*.schema.json`, `utopia-v1.schema.json`, `language.yaml` (ops and components), `check()` in `packages/runtime/package.ts`, the AI's spec prompt in `packages/forge/forge.ts`, and the contract copy in `docs/contracts/app.file/`. Part schemas also named themselves `https://utopia.dev/spec/...`, a second domain nobody serves, and `scripts/spec-urls.mjs` published a third copy at `/spec/v2.json`.

## Decision

- **Source: JSON Schema, not Zod.** The schema is the source for the validator, the editor (LSP completion and hover), the reference tables (`scripts/docs-ref.mts`) and the published contract. `packages/spec/language.yaml` stays the source of the op, component and permission lists; `scripts/language.mts` writes `language.gen.ts`, the op section of the v1 schema and the generated v2 parts, and its `--check` (run by `test/language.test.ts`) fails when they are stale.
- **One address.** The published schema is the contract `app.file` (`/contracts/app.file/<version>.schema.json`, `latest`, `v<major>`), and an app's `$schema` names it. The parts name each other by bundle-local ids (`ui.schema.json`), so the bundle needs no other host; `test/spec-ids.test.ts` fails if a part names one. `/spec/v2.json`, `/spec/v2.2.json` and `/spec/v2.2.0.json` are copies of that same file made by the Pages build.
- **Not done here:** `check()` and the forge `SPEC_PROMPT` field list are still hand-kept. They are the next place to cut; they read `KEYS` and the schema's property lists, which is a separate change with its own golden.

## Why

Tried: the 29-line triggers part and its external `$ref` to the v1 file written in Zod 4 and emitted with `z.toJSONSchema` (draft 2020-12). It works, but the Zod text is as long as the JSON, needs `.meta({ $ref })` for every shared definition, and gains only TypeScript types that nothing consumes for these parts (op and component types already come from `language.yaml`). The larger half of the format is A2UI's own vendored JSON Schema (`spec/a2ui-v1.0`), which cannot be expressed in Zod without losing the standard's text. A rewrite would add a layer, not delete one.

## Standard and library considered

JSON Schema 2020-12 (the A2UI v1.0 files are in it), `$id` and `$ref` resolution per RFC 3986. Libraries: Zod 4 `z.toJSONSchema` (already used for the other contracts; tried, see Why), `json-schema-to-ts` and `quicktype` (types from JSON Schema; not added: nothing consumes the types), `ajv` (the validator, kept), `vscode-json-languageservice` (the editor; needs a `workspaceContext` to resolve relative `$ref`s).

## Why no better way

The A2UI schemas are standard JSON Schema, so JSON Schema has to be the source of at least that half; two sources (Zod for ours, JSON Schema for A2UI's) is more than one. Generating the small hand parts from Zod would trade 600 lines of JSON for about as many of TypeScript.

## Alternatives considered

- Zod for all parts: tried above; no net deletion.
- Generate TypeScript types from the schema: no consumer, new dependency.
- Keep `utopia.dev` ids: a domain that serves nothing, and a second address for one schema.

## Consequences

- Spec 2.2.0: the schema text changed (ids and refs only; the format's meaning did not). A golden run of every file in `apps/` and `games/` gave the same messages before and after.
- Editors that followed the old part ids (none documented) fetch the parts through the bundle.
- Follow-up: derive `check()`'s key list and the `SPEC_PROMPT` field list from the schema.
