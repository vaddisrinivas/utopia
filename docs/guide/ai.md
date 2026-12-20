---
title: App maker - how failures are read and fixed
summary: How the app maker is scored, and how a failed run is read and fixed.
---

# App maker: how failures are read and fixed

`npm run eval:apps` (see `eval/README.md`) scores the app maker. A failed run is one of:

| class | what it is | whose side |
|---|---|---|
| invalid JSON | the reply is not parseable (a missing comma in a long file) | ours: `extractJson` now names the text around the break so the repair round fixes that spot |
| schema error | parses, but `check()` refuses it (for example `about.reasons` values not plain strings) | ours: the prompt states the contract; the model's repair rounds see `check()`'s exact messages |
| talk, no app | the model answered with a question or "a plain list is a better fit" (`Talk`) | the app asks the person; the benchmark cannot, so `runOne` asks once to build anyway |
| structure / judge fail | a valid app that misses checklist items | the model or the guided spec's reach; checks and judge are never loosened |
| truncated | `finish_reason` length / `max_tokens` | none seen for gpt-6-luna (largest reply 19777 output tokens) |

Guided mode builds a plain list, log, checklist or counter from a small spec, so it cannot meet relation, session, scene or game checklist items by design; its low pass rate on tiers 2 to 6 is that limit, not a bug.

What the app maker does before a model call is repeated (EV3, `packages/ai`): `autofix` repairs by code what models get wrong the same few ways (a permission an op needs or none needs, an unknown key, a time that is not HH:MM; each fix is logged, a valid app is returned untouched), then `check()`. The repair round's text (`feedback`) adds the allowed values to problems that did not list them and, in the eval or any host that can run the app (`generate(..., { probe })`), what the scripted add / edit / run did ("add ran but changed no data"). A Claude key with a schema sends it as a forced tool (`input_schema`); OpenAI, Azure and Gemini send `response_format: json_schema`. Spec-first (`packages/ai/specfirst.ts`, used by the shipped maker and the eval): for a new app, `generate()` first has the model fill a small family spec held to a JSON Schema made from a zod shape, and `packages/ai/family.ts` `compose` expands it (the same generator that makes the catalog apps; it reads the bundled `packages/ai/family.gen.ts`, made by `scripts/family-gen.mts` from `catalog/`, never `catalog/` at runtime). "none" (a game, 3D, AR), a failed spec, a base app to change, or a request that needs a block guide falls back to the full-JSON path above; `generate(..., { specFirst: false })` skips spec-first.

Benchmark budget trap: `--attempts N` caps model calls per prompt, and after the cap the AI repeats its last reply. `generate` has 3 repair rounds, so `--attempts 1` runs none of them: an invalid or failing reply is "repaired" with the same text, then falls back to the guided plain list (valid, but it misses the checklist). The first gpt-6-luna scorecard used `--attempts 1`; read its freehand column as "no repair rounds", not as the model's ceiling. Use `--attempts 3` or more for a fair freehand score.

**3D, AR and game families (EV6).** Three more spec-first families, all catalog data (`catalog/families/{scene,ar,game}.template.json`, parts `scene3d`, `arplace`, `game`; `derive()` adds `sceneNodes`, `arNodes`, `scoreItem`): `scene` is the list plus a Scene3D (one shape per entry, size from the number field, shape from the choice), `ar` the same as an ARScene (permission `ar`), `game` a catch game (Game block: score, three lives, 60 s timer) whose finished runs are added to the list (needs a number field; the score goes there). Examples: `catalog/variants/{scene,ar,game}/`. A game with its own rules, models from a connector or levels still falls back to full JSON. `test/family-3d-game.test.ts` composes a hand spec per family (no model) and checks that it passes `check()` and opens.

Confirm and follow-ups (CONF1, `packages/ai/specedit.ts`): the shell shows "I'll make: name — fields, screens, actions" after the model's spec and before `compose`, with one-tap edits (remove a field, add a suggested one, rename, change family from the shortlist); edits change the spec only (`generate(..., { confirm })`). A change request on a spec-backed app (`generate(ai, text, base, ..., { spec })`) has the model fill a small validated patch (fields to add or remove, a name), rebuilds from the patched spec, and keeps old field keys, so the app's data stays. Edit self-check (MT1, `packages/ai/selfcheck.ts`): every whole-file edit prompt carries `EDIT_RULES` (change only what was asked, fix the action behind a complaint, wire a new field everywhere, put rules in the model); after the edit `editNotes` tells the repair round when the app is unchanged or lost lists, actions, relations, rules, state machines, schedules or shares the request did not ask to remove; the shell passes `probeNotes` (scripted add / edit / run, "ran but changed no data") as the probe, so one user turn gets up to 2 internal repairs and ends with an app that was played. The eval's `--turns 2` gives a failed app one simulated correction ("Also needs fields X, Y", built from the target, `eval/twoturn.ts`) and reports pass@1 and pass@2.

Best-of-N and shortlist (EV5): `generate(ai, text, undefined, undefined, { bestOf: 3 })` makes 3 spec candidates in parallel and keeps the best by a fixed order (draws, plays, fewest autofixes, shortest); the default stays 1 because each candidate is one more model call. `packages/ai/shortlist.ts` ranks families by word overlap with the description (no model); the spec call can offer only the top 3 plus none, but with a 45% top-3 hit rate on the current 84 variants it is opt-in (`specFirst(..., { shortlist: true })`).

Best-of-N candidates differ (EV7): candidate 1 asks plainly; the others add a fixed hint (simplest, fuller, second-closest family) and send `temperature` 0.7. `AI.reply` takes an optional 5th `temperature`; adapters omit it when unset.

## The app spec (KIT1)

The model names things; the generator builds the app. The spec is published as JSON Schema at `packages/spec/app-spec.schema.json` (`$id` https://utopia.dev/spec/v1/app-spec.schema.json, one `oneOf` branch per family plus `none`). Point an editor at it with `"$schema"` for autocomplete. It is generated by `npx tsx scripts/family-gen.mts` (`--check` is the drift test) from `packages/spec/vocabulary.json` and the family templates; do not edit it.

- Components come from field types (`vocabulary.json` `components`): text, longtext, number, a short number range, choice, bool, date. The spec has no component choices.
- A family's `required` fields (template; default: a text title) are added when missing; `suggested` ones show in the schema. A spec whose `kind` runs on a type (counter and log: number, checklist: bool) gets that field (`kindNeeds`).
- The `core` part (add, edit, save, remove, toggle, bump) cannot be omitted (`mandatoryParts`); `missingOps()` lists any action a kind lacks.
- One vocabulary: canonical field names and synonyms (`names`), units, kinds, messages. The spec schema, `toVariant` (renames `name` to `title`, `minutes` to `mins`), and the reference scorer read it. Add a name there, not in code.
- Spec errors are plain words with the fix (`explainSpec`, messages in the vocabulary, stable keys for translation) and go back to the model on its retry.
- `specSchemaFor(families)` gives the request schema with only the shortlisted branches (`anyOf`).

Request schema (KIT2): `one()` sends `specSchemaFor(shortlist)` to every provider: an object root `{spec}` holding an `anyOf` of the shortlisted families' branches plus none (OpenAI strict `response_format`, Anthropic tool `input_schema` and the others take an object root and no `oneOf`). `unwrapSpec` reads the reply, bare or wrapped; zod stays the validator. A wrong family in a spec says the valid ones and the closest ("Closest: money"), in `./validate` too. `KIT_FULL=1 npx vitest run test/kit2-spec.test.ts` plays 500 random specs through add, edit and run (default 100).
