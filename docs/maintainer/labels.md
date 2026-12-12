# Labels and first issues

Back to the [maintainer guide](index.md). Creating labels is an owner action on GitHub: run `scripts/labels.sh` once (needs `gh` signed in with write access to the repository; it is safe to run again).

| Label | Use |
| --- | --- |
| `bug`, `app` | Set by the issue templates |
| `good first issue` | Small and self-contained, names the files and the test to write, no design question open |
| `help wanted` | We would welcome a pull request, any size |
| `area:sync` `area:apps` `area:shell` `area:tools` `area:docs` `area:ci` | Where the change lands; also which maintainer to ask |
| `needs-info` | Waiting for the reporter; close after two weeks of silence |
| `no-test-needed` | A `fix` PR a test cannot show: the `pr` check lets it through (say why in the PR) |
| `synthetic` | Opened and closed by the synthetic check ([CI](ci.md)) |
| `security` | Hardening work only. A vulnerability is reported privately ([SECURITY.md](../../SECURITY.md)) |

Triage within a week: label, ask for what is missing, or close with a reason. A `good first issue` carries a comment with the file to start in.

## Seed issues

Ready to post once the labels exist (each is `good first issue` plus an area label):

1. **A new starter app:** copy a small file from `apps/`, change its purpose, make `npm run check-app apps/<yours>.utopia.json` pass. *area:apps*
2. **Translate a missing string set:** run `npx tsx scripts/check-strings.mts`, fix one language's gaps in `src/shell/strings`. *area:docs*
3. **A worked example in a guide page:** add one to a page in `docs/guide`; `npm run docs -- --check` must stay clean. *area:docs*
4. **A unit test for an untested op:** pick an op in `packages/spec` with no case in the tests, add one. *area:apps*
5. **Tighten one ESLint warning class:** `npx expo lint` lists warnings; fix one rule's across the repo in one PR. *area:shell*
6. **A tool for the tool pack:** add one small text tool on the `tools` branch following its README, with a test. *area:tools*
7. **Accessibility pass on one screen:** run the axe check (`scripts/shell-check.mts`) on a screen, fix one finding. *area:shell*
8. **Add a `fix`-PR example to CONTRIBUTING:** a worked fix whose first commit is the failing test. *area:docs*
