# Spec versioning (app format)

Back to the [maintainer guide](index.md). Schema: `packages/spec/utopia-v1.schema.json`. Reference: [app file](../reference/app-file.md).

**Status: draft, owner decides.**

## Versions

- `utopia.v` is the format version. Today it is `1`.
- The npm package version of `@utopia/spec` is separate; it follows semver.
- The schema's `$id` is the stable address. A published copy is planned at `…/spec/v1.json` and `…/spec/1.x.json` (not yet published; see the audit row H061).

## Semver rules for the format

| Change | Kind | Example |
| --- | --- | --- |
| New optional key, component, op or permission | Minor | A new `kind` of chart |
| New warning or lint | Minor (patch if fixes only) | `check()` warns about a deprecated key |
| Stricter check that rejects files that worked | Major | Refusing a previously accepted value |
| Removing a key or op | Major, after [deprecation](deprecation.md) | |
| A file that needs a newer level | Old builds refuse it (`needs`) | The format's own rule |

Unknown keys warn only, so an older Utopia still opens a newer file ([reference](../reference/app-file.md)).
