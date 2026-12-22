# ADR 0108: Secrets stay on the device; a key moves only by deliberate device-to-device hand-off

- Status: Accepted
- Accepted by: owner (chat, 2026-12-20)
- Date: 2026-12-20
- Related: ADR 0097 (2.8.5 batch), commit 8d577fb5d, docs/roadmap/reports/SECRETS-AUDIT.md
- Evidence: SECRETS-AUDIT.md (verified in source): snapshot() carried `vault: vaultOut(vaultKey())` to public Nostr relays and Drive/folder heads, sealed with a key from the sync code.

## Context

The snapshot carried a sealed vault (AI key, connector tokens, DAV, Drime, hook, share, Google client). Anyone with the sync code could open it, and a weak code allowed offline guessing. The owner's rule: secrets never leave the device.

## Decision

Secrets never sync. Commit 8d577fb5d dropped the vault from the snapshot, folder head and backups, ignores an older device's `vault` in the merge, and Settings says keys stay on the device. A key moves only by a deliberate hand-off from one device to another, end-to-end encrypted. `packages/sync/vault.ts` is deleted (nothing imported it but one test). Local secrets are never deleted by this change.

## Why

A relay or drive that holds ciphertext under a guessable code is a leak path; per-device secure storage (Keychain, Keystore, non-extractable web key) is not.

## Alternatives considered

- Keep the sealed vault, require a strong code: still one shared secret guards every key.
- Password-manager export only: no in-app path for the owner.

## Consequences

- A new device needs keys added again (or handed off device-to-device).
- Backward compatibility: dropped for the vault; old files carrying `vault` are read and ignored.
- Follow-up lane: non-secret settings (ai-url, model, connApps, mcpServers, modes) should still sync; they travelled in the vault and now do not.
