# D001: public or closed repository (analysis)

**Status: analysis, owner decides.** Facts are from the repo as it is; no change is made by this draft.

## Facts

- The release process describes a private primary repo that mirrors a snapshot to public `main` ([release](../release.md)).
- The public repo has a snapshot of `main`, not history of the private work.
- The licence is the Utopia Sustainable Use License (fair-code, source-available): anyone who shares or hosts a version must publish its full source under the same terms ([LICENSE](../../../LICENSE)).
- Secrets are never committed; gitleaks runs in CI and `.utopia-key` is local ([security](../security.md)).

## Options

| Option | What changes | What it costs |
| --- | --- | --- |
| A. Public, mirror as today | Nothing | Snapshot lag; contributors work on a copy |
| B. Public, primary on GitHub | Move the primary to the public repo | Full history visible: scan it first for personal data and keys |
| C. Closed | Repo private; public page only | Contributors and the public mirror end; the licence's "publish source" duty still applies to any shared build |

## Pre-checks for B

1. Gitleaks over full history (`gitleaks detect`) with the repo's `.gitleaks.toml`.
2. Scan history for emails, phone numbers and names (the rule in [maintainer principles](../index.md#principles)).
3. Confirm no built artifacts with keys are in history.

## Decision

_Owner to write here: A, B or C, date, and the scan result if B._
