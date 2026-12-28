# CI workflows

Back to the [maintainer guide](index.md). Files are in `.github/workflows/`.

**The gate is `scripts/mirror.sh`, on this Mac, before every push:** gitleaks, emails, brand, typecheck, size, contracts, lint, knip, actionlint, `npm audit`, every vitest test against one pinned `tools` commit, the web build and its scans, and the browser checks in Chromium. It pushes only if all pass, and records the tools commit as `Tools-Of`. GitHub runs only the release builds; every other workflow below is manual (Actions › Run workflow), kept to re-check a commit on clean Linux runners, including WebKit, which is not run on macOS.

| Workflow | Runs on | What it does |
| --- | --- | --- |
| `ci.yml` (CI) | Push to main or master, pull requests, manual | In parallel: `static` (typecheck, `brand:check`, lint, knip, `npm audit` high, audit signatures, `npm ls`); `test` (vitest in 4 shards on Node 22 and 24); `web` (the Pages build, parity-leak check, release scan, size budget, the debug build; uploads both as the `web` artifact); `e2e` (Playwright against that artifact and a sync relay); every app in Chromium (`apps`, four parts); nightly and on demand also the coverage floors and every app in WebKit; on pull requests `pr`; on a push to main `devices` (the full device matrix). The `ci` job is green only when all of them are |
| `release.yml` (Release) | A `v*` tag, or manual dispatch with a tag | `check` accepts the tag only on a snapshot `scripts/mirror.sh` pushed (a `Mirror-Of` trailer) and builds with its `Tools-Of` tools commit; then web, Android APK, Mac DMG, SBOM, publish. The iPhone/iPad `.ipa` is built on a Mac (`scripts/release-ios.sh`) and attached with `gh release upload` |
| `pages.yml` (Pages) | Manual, and called by release | Builds the web app and deploys to GitHub Pages with the signed catalog from the `apps` branch. Serves from `/` on a custom domain from `brand.json`, else under `/<repo>` |
| `devices.yml` (Devices) | Manual | The device matrix, in parallel jobs: parity replay, screenshot set and faked hardware checks on Android emulators (modern, low-memory), iOS simulators, the Mac app and Windows browsers. On a CI push the Windows jobs use CI's `web` artifact instead of building again |
| `codeql.yml` (CodeQL) | Manual | CodeQL (`security-extended`) on the JS/TS code; results in the Security tab |
| `security.yml` (Security) | Manual | gitleaks with `.gitleaks.toml`: the pushed commits, and the whole history every Monday. The binary is pinned by version and sha256 |
| `scorecard.yml` (Scorecard) | Manual | OpenSSF Scorecard; SARIF in the Security tab |
| `workflow-lint.yml` (Workflow lint) | Manual | actionlint (with shellcheck on every `run:`) and zizmor (pedantic persona, `.zizmor.yml`: injection, permissions, pinning, cache poisoning, dangerous triggers): both must report nothing. Run them locally with `actionlint` and `uvx zizmor --config .zizmor.yml --persona pedantic .github/workflows` |
| `reproducible.yml` (Reproducible) | Manual | Builds the web app on two runners and diffs every file's hash; rebuilds the tool pack with a throwaway key and compares its family files with the published ones |
| `synthetic.yml` (Synthetic check) | Manual; `nightly-quality.yml` runs the same `scripts/live-check.sh` every night, and only fails with the reason in its summary | Fetches the live tool pack index and files, the catalog, the phones' signed updates (their yearly certificate needs 90 days left), the Mac app's signed list and (when the `RELAY_URL` repository variable is set) the relay's `/health`; started by hand, opens one `synthetic` issue on failure and closes it when the checks pass again |

## Devices

The nightly and release-time device workflow. Full matrix and how to run it locally: [device matrix](devices.md).

## What blocks a merge

CI's jobs (all roll up into `ci`): typecheck, brand check, lint, tests, audit (high) and audit signatures, a clean `npm ls`, knip, the web build, the size budget, the parity-leak check and the browser checks; the unit tests on Node 22 and 24 in shards; and on pull requests the `pr` job (a Conventional Commits title; a `fix` touches a test, or carries the `no-test-needed` label and says why). The gitleaks and CodeQL workflows run beside it. Fix or document each audit finding rather than disabling the step. Make these *required status checks* in the repository's branch protection (an owner setting: `ci`, `gitleaks`, `analyze`, `actionlint`, `zizmor`).

### Size budget

`scripts/budget.mjs` fails CI when the web app's gzipped JavaScript (total and biggest file), the biggest tool family, or the time to hash and compile that family grows more than 10% over `scripts/budget.json` (the timing: five times, since runners vary). A real increase: run `node scripts/budget.mjs dist public/toolpack --update` after a build, commit the new baseline and say why in the commit.

### Triage: CodeQL, gitleaks, audit

A CodeQL alert is a true positive until shown otherwise: fix it, or dismiss it in the Security tab with a reason ("used in tests", "false positive: input is X"). A gitleaks hit on a real secret means rotate first, then remove; on a test vector, add the path or the rule to `.gitleaks.toml`'s allowlist with a comment. An `npm audit` finding: fix, pin with `overrides`, or record why in the PR.

## Notes

- Concurrency: a newer push to a pull request cancels its older CI run; a run on main is never cancelled (a release waits for it), and a device run is keyed by its commit.
- Caching: npm through `setup-node`, the Playwright browser through `actions/cache`, Gradle through `setup-gradle`; release and Pages jobs restore no cache.
- Screenshot baselines are per OS. Until `test/baselines/linux` is committed, Linux runs write new ones to `review/screens/new/linux` for you to inspect and commit.
- The device matrix runs on CI for every push to main and gates the release by way of the `ci` result ([ADR 0015](../decisions/0015-one-release-after-device-checks.md)); a slow macOS runner makes that run long, not the release.
- Every Action is pinned to a commit SHA with its tag in a comment (a test enforces both); Renovate (`helpers:pinGitHubActionDigests`) keeps the SHAs fresh ([dependencies](dependencies.md)). Workflows declare their token permissions at the top and untrusted text (a PR title) reaches a script only through `env`.
- Run the workflow files through the `yaml` package after editing: a colon inside a plain `run:` line breaks the file (`test/repo-health.test.ts` does it).
- The browser checks read real UI, so a UI change can need its e2e script updated in the same commit.
- A fork sets its identity in `brand.json` ([fork guide](../guide/fork.md)); `brand:check` guards it.

## Hardening the workflows themselves

- Every workflow starts from `permissions: {}` or `contents: read`; each job grants only what it needs (the release's `publish` job alone has `contents`, `id-token` and `attestations` write). Every checkout sets `persist-credentials: false`.
- No `pull_request_target` or `workflow_run`; PR text reaches a script only through `env`; the release jobs restore no cache (no `cache: npm`), so nothing a branch wrote can reach a published file. A test enforces each of these.
- Release jobs on Linux start with StepSecurity's harden-runner in `audit` mode. After a few releases, read the egress report in each run's summary, then switch `egress-policy` to `block` with an `allowed-endpoints` list.
- Security scans (gitleaks, CodeQL, audit, signatures, the release scan) have no `continue-on-error`: a finding fails the build.

### Repository settings (owner, one time)

GitHub › the repository › Settings:

1. **Environments › New environment `release`:** tick *Required reviewers* and add yourself; leave *Prevent self-review* unticked while you are the only maintainer; under *Deployment branches and tags* choose *Selected branches and tags* and add the tag pattern `v*`. Then move the four secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) from *Secrets and variables › Actions › Repository secrets* into this environment's secrets and delete the repository-level copies. The release's `android` job then waits for your approval.
2. **Rules › Rulesets › New tag ruleset:** target `v*`, enforcement *Active*, rules *Restrict creations*, *Restrict updates* and *Restrict deletions*, bypass list: you only.
3. **Rules › Rulesets › New branch ruleset:** target the default branch (`main`), rules *Require a pull request before merging* with *Require review from Code Owners*, *Require status checks to pass* (`ci`, `gitleaks`, `analyze`, `actionlint`, `zizmor`), *Block force pushes*, *Restrict deletions*.
4. **Actions › General:** *Fork pull request workflows from outside collaborators* → *Require approval for all outside collaborators*; *Workflow permissions* → *Read repository contents and packages permissions*, and leave *Allow GitHub Actions to create and approve pull requests* off (no workflow opens pull requests); *Actions permissions* → *Allow select actions* with *Require actions to be pinned to a full-length commit SHA*.
5. **Code security:** enable *Private vulnerability reporting*, *Dependabot alerts*, *Secret scanning* with *Push protection*, and *Code scanning* (CodeQL and Scorecard upload here).
6. **Variables:** optionally set `RELAY_URL` (Settings › Secrets and variables › Actions › Variables) for the synthetic check.
7. **Labels:** run `scripts/labels.sh` ([labels](labels.md)).
