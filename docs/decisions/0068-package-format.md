# ADR 0068: One package format for apps, tools, widgets, looks, connectors, games and plugins

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

Today each kind ships its own way: apps as `.utopia.json`, tools via a toolpack index (`toolManifest`, `toolpackCompat` in `contracts/schemas.ts`), looks and widgets as data. The 2.7 plan adds a registry (L19), devkit (L20), connectors as plugins (L21) and tool installs (L23). Spike (`docs/roadmap/prep/spikes-platform.md` #3): a plain ed25519 signed index beats TUF and sigstore for now.

## Decision

1. **One package**: a manifest plus files. Kinds: `app`, `tool`, `widget`, `look`, `connector`, `game`, `plugin`, `library`.
2. **Manifest** (`spec/v3/package.schema.json`): `id`, `kind`, `version` (semver), `pluginApi` (the host plugin API version it targets, **separate** from the package version), `requires`, `permissions`, `entry`, `files` with sha256 and size, `publisher`, `signature`.
3. **Signature**: ed25519 over the canonical manifest (files listed by hash). Minisign-format keys; verify with a pure JS library (@noble/ed25519). Unsigned packages install only from a local dev source, flagged.
4. **Registry** = a **signed static index** on static hosting: entries `{ id, version, sha256, size }`, index `seq` (monotonic) and `expires`. The client keeps the highest `seq` seen and rejects lower (rollback) or expired (freeze). Two keys: an online **CI release key** signs the index; an offline **root key** signs rotations and revocations of the CI key. *Known limit (2.8.10): the app has no client for this registry yet, so it neither keeps the highest `seq` nor refuses an older registry index; the code for that was never connected and is removed. The signed index of the tools is a different file, and an older one of those is refused (`packages/runtime/toolload.ts`).*
5. **Plugin API version**: integer; host supports a range. A package needing a newer API shows "update Utopia", never half-runs.
6. **Connectors and OAuth are plugins**. No client ids baked in the binary; the user pastes their own in Settings, optional fields; a connector package never carries one (owner rule).
7. Downloaded packages never contain native code; code runs only in the sandbox ([ADR 0071](0071-sandbox.md)). Install is per workspace ([ADR 0062](0062-workspaces.md)).

## Why

One format means one signer, one verifier, one update path and one checker. A static signed index needs no server logic, works offline from a mirror, and gives rollback and freeze protection with little code.

## Alternatives considered

- TUF (tuf-js): stronger roles and thresholds, but needs repo tooling and timestamp re-signing; adopt later for third-party registries.
- sigstore: keyless provenance, but online services and heavy for React Native.
- Per-kind formats: today's state; duplicates signing and update logic.
- Version = plugin API version: forces republishing every package on each host change.

## Consequences

- Lanes and files: **L18** `packages/runtime/package.ts` (parse, verify, version checks), `spec/v3/package.schema.json` and `package.ts` (W0); **L19** `relay/registry` (publish, ratings, takedown, malware scan, review queue); **L20** `packages/forge` (sign, check, build); **L21** `packages/connectors`; **L23** `packages/tools`.
- Root key is generated offline by the owner; CI key rotation is a signed index entry. Key custody is an open owner decision.
- Existing toolpack indexes migrate with a converter and goldens.
