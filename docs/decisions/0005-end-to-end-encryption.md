# ADR 0005: End-to-end encrypted sync and storage

- Status: Accepted
- Date: 2026-12-06 (from the commit history)

## Context

Relays and cloud folders are untrusted by design ([ADR 0003](0003-local-first-no-server.md)). They hold the data of every user who syncs.

## Decision

Sync content is encrypted on the device with AES-GCM. The key comes from a random sync code made on first start (PBKDF2-SHA256) and never leaves the device unencrypted. The blob is bound to its space id and revision as additional data, so it opens only where it was written, and an older relay copy is refused. A relay sees a random space id, a revision number and ciphertext. Secrets (AI key, accounts) are kept in the Keychain or Keystore on phones, and encrypted under a non-extractable key in IndexedDB on the web. A locked app's data is sealed under its own key.

## Why

- The operator of a relay, or anyone who reads a shared folder, learns nothing useful.
- The code is the identity: no account is needed to be "you" across devices.
- Primitives come from `@noble/*` and the platform, not our own crypto.

## Alternatives considered

- **Plain sync to a trusted server**: contradicts the local-first rule.
- **Per-provider encryption only (Drive, Dropbox)**: not portable, and the provider holds the keys.

## Consequences

- Whoever has the sync code has the data; the code is shown to write down and shared by QR between your own devices.
- Details and threats: [threat model](../THREAT-MODEL.md), [Everywhere](../design/everywhere.md).

[All decisions](index.md)
