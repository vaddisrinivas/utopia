# ADR 0014: Web passkeys are opt-in and off by default

- Status: Accepted
- Date: 2026-12-07 (from the commit history)

## Context

A web passkey (WebAuthn) can unlock the app in a browser, but creating one writes an entry into the person's keychain (iCloud Keychain, Windows Hello, the browser's password store).

## Decision

Web passkeys are gated by a Settings switch (One app only), default off. Nothing in Utopia prompts to save a passkey unless the person turns it on. Where a passkey is on, a PRF-derived key may carry the sync code as an option. The native secure store (the app's own Keychain, no prompt) is unaffected.

## Why

- The owner did not want Utopia entries in a keychain by surprise.
- The code works everywhere as the fallback.

## Alternatives considered

- **On by default**: convenient, but a surprise write to the person's credential store.
- **No passkey support**: loses a real convenience for those who want it.

## Consequences

- Per-app lock on the web uses the code unless the switch is on.
- Do not flip the default or add other keychain prompts without asking.

[All decisions](index.md)
