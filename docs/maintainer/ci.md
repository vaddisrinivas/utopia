# CI workflows

Back to the [maintainer guide](index.md). Files are in `.github/workflows/`.

| Workflow | Runs on | What it does |
| --- | --- | --- |
| `ci.yml` (CI) | Every push to `main` or `master`, and pull requests | `npm ci`, typecheck, `brand:check`, lint, tests, `npm audit --audit-level=high` (blocking), `knip`, the Pages web build, a check that the parity debug screen did not leak into it, a debug web build, then the Playwright browser checks against a static server and a sync relay. Uploads `review/` and screenshots on failure |
| `release.yml` (Release) | A `v*` tag, or manual dispatch with a tag | Verifies the tag, runs checks and the fast device checks, deploys Pages, builds Android (APK and AAB) and the Mac DMG, attaches them to a release |
| `pages.yml` (Pages) | Manual, and called by release | Builds the web app and deploys to GitHub Pages with the signed catalog from the `apps` branch. Serves from `/` on a custom domain from `brand.json`, else under `/<repo>` |
| `devices.yml` (Devices) | Nightly (04:17 UTC), manual, and called by release with `fast: true` | The device matrix: parity replay, screenshot set and faked hardware checks on Android emulators (modern, low-memory), iOS simulators, the Mac app and Windows browsers. `fast` runs web and Windows only |

## Devices

The nightly and release-time device workflow. Full matrix and how to run it locally: [device matrix](devices.md).

## What blocks a merge

CI's `check` job: typecheck, brand check, lint, tests, audit (high), knip, the web build, the parity-leak check and the browser checks. Fix or document each audit finding rather than disabling the step.

## Notes

- Concurrency groups cancel superseded CI runs but never cancel a release.
- Screenshot baselines are per OS. Until `test/baselines/linux` is committed, Linux runs write new ones to `review/screens/new/linux` for you to inspect and commit.
- The hosted emulators are slow and macOS runners are scarce, which is why the full matrix is run locally before tagging and nightly runs do not block ([ADR 0015](../decisions/0015-one-release-after-device-checks.md)).
- Actions are pinned to major versions; Renovate proposes bumps ([dependencies](dependencies.md)).
- The browser checks read real UI, so a UI change can need its e2e script updated in the same commit.
- A fork sets its identity in `brand.json` ([fork guide](../guide/fork.md)); `brand:check` guards it.
