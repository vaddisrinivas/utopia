# Security

Utopia runs app files that strangers can share, so the boundary between an app and the device is what we care about most.

## What we consider a vulnerability

- An app file that runs code, or calls a native feature, network host or another app's data that it didn't declare and you didn't approve.
- A way to install a tampered or re-signed app over a pinned publisher.
- Sync leaking plaintext data, or the sync key, to the relay.
- AI keys leaving the device for anything other than their own provider.
- Crashes or hangs caused by a crafted app file (oversized pointers, regexes, expressions, etc.).

## Reporting

Please don't open a public issue for a vulnerability. Use GitHub's **private vulnerability reporting** ("Report a vulnerability" on the Security tab). Include an app file or steps that reproduce it. We'll acknowledge it within a few days and credit you in the fix unless you'd rather not be named.

## Design notes

See the [threat model](docs/THREAT-MODEL.md) for what is protected, from whom, and what is out of scope.

- Apps are data only: A2UI components, a fixed set of actions and pure functions. Nothing is evaluated as code.
- Every native call is checked against the app's declared permissions (`gate()` in `src/utopia/package.ts`). The consent screen shows the same list.
- `fetch`, `Embed` and `Lottie` reach only the `https` hosts the app declares.
- Publisher signatures are ed25519 (`src/utopia/sign.ts`). Devices pin the first publisher key per app.
- Sync is AES-GCM with a key derived from the sync code (PBKDF2-SHA256). The relay stores only ciphertext.
