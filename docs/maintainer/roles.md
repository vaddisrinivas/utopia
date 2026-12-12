# Roles

Back to the [maintainer guide](index.md). Governance: [GOVERNANCE.md](../../GOVERNANCE.md).

**Status: draft, owner decides.** Today one person holds every role. The split below is for when a second person joins. Until then the maintainer acts for all roles and records each approval in the release notes.

| Role | Does | Can | Cannot |
| --- | --- | --- | --- |
| Owner | Scope, licence, store and Apple accounts, the signing key ceremony | Approve releases, rotate keys | Merge without review |
| Maintainer | Reviews, merges, runs the gate, cuts release candidates | Merge to `main`, prepare tags | Push a tag alone once two-person approval is on |
| Release approver | Second check of a release: device matrix, notes, checksums | Approve a tag | Merge code |
| Security responder | Triage of advisories, fix review | Publish advisories | Change keys alone |

## Two-person approval for tags (proposed)

1. The maintainer prepares the tag and the notes.
2. A second person (release approver) checks the device matrix results and the notes.
3. The tag is pushed only after that approval is recorded on the release PR.

Enforcement needs GitHub branch or tag protection rules set by the owner. This document does not change them.
