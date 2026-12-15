# Forever Utopia: the charter

**The promise:** your apps and data remain usable, understandable and recoverable even when a provider disappears, an update fails, or the maintainer leaves.

This charter is a list of commitments, each with the requirement that makes it checkable and where it is enforced or tested. Where a requirement is not yet built, its status says so. Charters are only as good as their tests, so a row with "not yet" is an open item, not a promise.

## 1. Survive the project

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| Data lives on the device, not on a Utopia server ([ADR 0003](decisions/0003-local-first-no-server.md)) | No server code in the app; sync and storage are optional | Done |
| Export and backup in open formats, readable without Utopia | Backup and import tests (`test/backup.test.ts`, `test/import.test.ts`) | Partly: open format per app is planned (audit item U062) |
| Apps are plain JSON files anyone can open ([ADR 0002](decisions/0002-json-apps-not-code.md)) | `test/schema.test.ts`, app checker | Done |

## 2. Keep old apps useful

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| An app file with a newer, unknown key still opens; unknown keys only warn | `check()` in `@utopia/spec`; reference page states it | Done |
| Saved data survives an app update: `dataVersion` and migrations | `test/migrations.test.ts` | Done |
| Deprecated keys keep working for at least two minor releases | [deprecation policy](maintainer/deprecation.md) | Policy only; lint not built |

## 3. Work without compulsory AI

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| Every core action (add, edit, delete, open, sync, back up) works with no AI key | Ask bar is one of several paths; no AI call on the path of core actions | Design rule; not yet a test |
| Nothing is sent to an AI provider without the user's key and choice | [threat model](THREAT-MODEL.md) (AI calls go from the device with your key) | Done as design; checked in review |

## 4. Contain failures

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| One broken app does not stop the shell or other apps | Crash and hang tests (`test/crash.test.ts`) | Done |
| A bad update does not replace a working app; the old version stays | Versioned app history ("History"); [lesson L3 open](roadmap/REVIEW-2026-12-12-lessons.md) | Partly |
| A crafted file is refused, not partly applied | `check()` before install; atomic install | Done |

## 5. Make changes recoverable

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| Every version is kept until a person resolves it ([ADR 0022](decisions/0022-no-data-loss.md)) | Conflict history; sync tests (`test/crdt.test.ts`) | Done, with the compaction and history-limit exceptions listed in [known limits](guide/known-limits.md) |
| Each change shows an undo | Assistant changes show Undo | Done |
| Snapshot before a data migration | Not yet built | Not yet |

## 6. Bound the promise

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| A **supported core**: shell, runtime, data channel, permission gate, sync, backup | [Contributor architecture](contributor/architecture.md); [ownership](contributor/ownership.md) | Defined |
| **Experimental or community packs** are labelled and do not block the core | Packs are apps and tools on their own branch ([ADR 0016](decisions/0016-apps-on-their-own-branch.md), [ADR 0017](decisions/0017-tools-on-demand-own-branch.md)) | Done in structure; labels per pack not yet |
| **Deprecation periods** are written and checked | [deprecation policy](maintainer/deprecation.md) | Policy only |
| What is not promised is stated | [known limits](guide/known-limits.md), [LTS non-goals draft](maintainer/drafts/P001-lts-scope.md) | Draft |

## 7. Maintain the maintainers

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| A written succession plan: who holds keys and accounts if the maintainer leaves | [roles](maintainer/roles.md) (draft), [signing ceremony](maintainer/drafts/H092-signing-key-ceremony.md) (draft) | Draft, owner decides |
| A second release-capable maintainer | Two-person tag approval proposed in [roles](maintainer/roles.md) | Not yet: needs a person |
| Reproducible builds: same source gives the same artifact | Not yet verified | Not yet |
| A funding draft | [drafts](maintainer/drafts/index.md) | Owner decides |

Funding draft (owner decides): options are sponsorship, a paid support tier, a commercial licence (the licence already reserves commercial use to the author), or none. No option is chosen here.

## 8. Respect users

| Requirement | Enforced or tested | Status |
| --- | --- | --- |
| No usage or time-in-app metrics ([feature checklist](contributor/feature-checklist.md)) | Review rule | Done as rule |
| No personal data in seeds, tests or docs | `test/docs.test.ts` checks for emails and phone numbers in docs | Partly |
| Permissions shown before use; nothing runs without consent | Consent screen, `gate()` in `packages/runtime/package.ts` | Done |

## How this charter changes

Changing a commitment is a decision: add a record in [decisions](decisions/index.md). Dropping one needs the owner's approval.
