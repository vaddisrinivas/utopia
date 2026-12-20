# ADR 0081: Distribution without store accounts (signed APK, Obtainium/F-Droid, PWA on iPhone, unsigned ipa)

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity named
- Date: 2026-12-17
- Deciders: orchestrator (owner delegation)

## Context

No Apple or Google account exists (2.8 plan decision 4). `release-android.sh` only built after a full keystore, and gave no way to preview.

## Decision

- Android: a signed APK is the primary artifact, installed directly, via Obtainium (GitHub releases) or a self-hosted F-Droid repo. `release-android.sh --dry-run` prints the plan (`dry-run: key value` lines) and builds nothing; it also writes `SHA256SUMS` next to a real build.
- iPhone: the PWA (add to home screen) is the default path; the unsigned ipa (SideStore/AltStore) is the native option. Docs list what the native shell does that the PWA cannot.
- No store submission, no account creation, no scripts or core files touched.

## Consequences

- necessity: primitive (a dry-run mode and checksum are the smallest way to verify signing inputs and give Obtainium/F-Droid users a hash).
- Backward compatible: without `--dry-run` the script behaves as before.
