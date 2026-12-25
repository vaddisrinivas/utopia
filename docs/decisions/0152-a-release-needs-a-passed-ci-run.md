# ADR 0152: A release needs a passed CI run; a trailer or a repo file is not proof

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-23 Rows PROOF-N8, KL-mirrorTrailer.

## Context

The release gate accepted a snapshot on the strength of its `Mirror-Of` trailer, and core changes and budget raises are approved by lines in repo files. Anyone who can commit can write both.

## Options

1. A signature from an owner key: the only proof nobody else can write, but needs a new secret the owner manages.
2. The release workflow runs every check again: a second copy of ci.yml.
3. The release workflow requires ci.yml's own passed run on the tagged commit (chosen).

## Decision

`release.yml` refuses a tag unless GitHub lists a successful `push` run of `ci.yml` on `main` for that exact commit, and its `Tools-Of` commit is on the `tools` branch. `scripts/release.sh` waits for that run before dispatching. The run summary lists the last changes to the owner-only files, and the publish job sits in the `release` environment.

## Consequences

- A release waits for CI (about 75 minutes), and a red or flaky CI run blocks it until it passes.
- Not closed without an owner key or repository settings: whoever can push to `main` can weaken `ci.yml` in the same commit; the approval lines in `core-allow.yaml` are still only text. Required reviewers on the `release` environment (a setting, not a secret) put a person in front of publishing; anyone holding the owner's GitHub token can still approve. An owner signing key, verified against a key kept outside the repo, would close both.
