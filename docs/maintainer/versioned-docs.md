# Versioned docs plan

Back to the [maintainer guide](index.md).

**Status: plan, not built.** The docs are one version today: the one in `main`. The release build ships the matching help in the app ([generated bundle](../../src/shell/docs/content.gen.ts)).

## Goal

A reader on an older release can read the docs for that release, and the schema is at a stable address per version.

## Plan

1. **Stable addresses.** Pages published with the web build at `/docs/` (current) and `/docs/<x.y>/` (kept for each minor release from 2.2 on). The schema follows [spec versioning](spec-versioning.md).
2. **Tag the docs with the release.** The release workflow copies `docs/` into the Pages output under its version. No copy is edited by hand.
3. **Link from the app.** The in-app help shows the version it was built from.
4. **Retention.** Keep the last four minor versions. Older ones stay in git history.
5. **Test.** A test checks that every version folder's links resolve, as `test/docs.test.ts` does today for the current version.

## Not in this plan

- Translating the versioned docs. Languages follow [languages](../guide/languages.md).
- A docs site framework. The current generated pages are enough.
