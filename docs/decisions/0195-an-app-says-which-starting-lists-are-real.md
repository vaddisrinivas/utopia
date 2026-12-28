# ADR 0195: an app says which of its starting lists are real

- Status: Accepted 2026-12-27
- Date: 2026-12-27
- Related: ADR 0077 (seed rows are demo data), ADR 0089 (a spec is the source of every app)

## Context
`scripts/spec-build.mts` marks every starting list as sample data, and a fresh start empties those. That is right for an example's tasks and expenses. It also emptied what an app needs to work: Calendar's calendars, Grocery's staples with their aisles, Notes' templates, Fitness' library, Studio's and Field Notebook's menus, the questions of a quiz and the boards of a memory game.

## Decision
An app names those lists in `x-utopia-real`, in its own source (`extras.top` of `specs/apps/<id>.spec.json`):

```json
"x-utopia-real": ["staples"]
```

- The build leaves these lists out of `sample`, so a fresh start has them.
- The checker accepts them only while they hold no person, contact, amount of money, date or result (`PERSONAL` in `packages/runtime/package.ts`). A list that is not marked is told as before.

## Why
The name starts with `x-`, which every version keeps and never complains about, so the format has no new field. 2.8.8 and 2.8.9 decide by `sample` alone: they too start with the rows.

## Alternatives considered
1. A field `real` beside `sample`: older versions would call it an unknown key, and the schema would change.
2. A table of app ids in the build script: the app's own file would not say it.
3. No mark, only a shorter `sample`: the checker could not tell a forgotten list from a meant one.

## Consequences
- Only a fresh start gets the rows. Saved data keeps its lists, emptied ones too, and a row deleted on one device is not brought back by a new one.
- A device that opened an app before it joined adds that app's real lists to a workspace where the list was always empty, as any starting value already did.
- Four lists nobody can add to or delete from (`menu` in Studio and Field Notebook, `questions` in Quiz Streak, `boards` in Pair Up) got a new name, so people who started without them get them too.
- The example in Fitness no longer shows best lifts of the library's exercises: those numbers were somebody's.
