---
title: What Utopia Does to Earn Trust
summary: What leaves your device, whether your last backup was checked, how sync tolerates a wrong clock, how old data is trimmed, how to go back in time, and how a release is signed, each with the code and test that prove it.
---

# What Utopia does to earn trust

Each row is a promise, the code that keeps it and the test that fails if it stops being true. `test/trust.test.ts` checks that every file named here exists and that the test still contains the named check.

| Promise | Code | Test | Check |
|---|---|---|---|
| What leaves this device is listed, by feature, with how to turn it off | `packages/net/dataFlow.ts` | `test/dataFlow.test.ts` | every feature of the table |
| The last backup was read back and opened before it counts as "verified" | `packages/device/backups.ts` | `test/backupSlot.test.ts` | verified: true |
| A device whose clock is far ahead cannot win every conflict | `packages/runtime/session/crdt.ts` | `test/crdtCompact.test.ts` | holds back an edit stamped far ahead |
| Sync history is trimmed on a horizon, and a late device keeps its own edits | `packages/runtime/session/crdt.ts` | `test/syncDeltas.test.ts` | deltas across a compaction |
| You can put every app back as it was at an earlier time | `packages/device/restore.ts` | `test/dataloss/restore.test.ts` | restoreAll |
| Each release is checksummed, signed keyless and attested (SLSA build provenance) | `.github/workflows/release.yml` | `test/trust.test.ts` | cosign sign-blob |

Verify a download yourself with the commands in the maintainer's release page (`docs/maintainer/release.md`).

## Save diagnostics

Settings → Diagnostics → **Save diagnostics** writes one JSON file with the build, device class, app ids and versions, storage sizes and the last 50 failure lines. It holds no app content, keys, codes or addresses. Nothing is sent; you share the file if you want to.
