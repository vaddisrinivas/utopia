# Deprecation policy

Back to the [maintainer guide](index.md). Version rules for the app format: [spec versioning](spec-versioning.md).

**Status: draft, owner decides the windows.**

- A key, op or component marked deprecated keeps working for **at least two minor releases** of the spec (`utopia.v` stays 1).
- While deprecated, `check()` returns a warning that names the replacement. It never blocks install.
- A key is removed only in a new major spec version (`utopia.v` 2). Until then nothing that worked is removed (see [ADR 0009](../decisions/0009-libraries-over-handwritten-code.md): no feature deletions).
- Saved data: an update that reshapes data raises `dataVersion` and lists migrations ([sync format](sync-format.md#merge-rules-to-keep)). Migrations are not removed.
- Sync content: see the [compatibility statement](sync-format.md#compatibility-statement-owner-2026-12-12).

The lint warning for deprecated keys is not yet built; this page is the policy it will follow.
