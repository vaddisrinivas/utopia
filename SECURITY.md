# Security

Utopia runs app files that strangers can share, so the boundary between an app and the device is what we care about most.

## What we consider a vulnerability

- An app file that runs code, or calls a native feature, network host or another app's data that it didn't declare and you didn't approve.
- A way to install a tampered or re-signed app over a pinned publisher.
- Sync leaking plaintext data, or the sync key, to the relay.
- AI keys leaving the device for anything other than their own provider.
- Crashes or hangs caused by a crafted app file (oversized pointers, regexes, expressions, etc.).

## Reporting

Please don't open a public issue for a vulnerability. Use GitHub's **private vulnerability reporting** ("Report a vulnerability" on the Security tab). Include an app file or steps that reproduce it. We credit you in the fix unless you'd rather not be named.

### Disclosure timeline

| Step | Target |
| --- | --- |
| Acknowledge the report | 3 business days |
| Confirm or reject, and give a severity | 7 days |
| Fix a critical issue | 14 days |
| Fix a high issue | 30 days |
| Fix a medium or low issue | 90 days |
| Public disclosure | When the fix ships, or 90 days after the report, whichever comes first |

We ask you to keep the report private until then. If a fix needs longer, we tell you why and agree a new date. The owner confirms these targets; see [the draft list](docs/maintainer/drafts/index.md). The operational steps are in the [incident runbook](docs/maintainer/incident.md).

Critical means a stranger's app file or a network peer can read your data or keys or run code with no consent from you; high means it can do so with one ordinary tap. Supported versions: the latest release (the web app is always the latest).

## Design notes

See the [threat model](docs/THREAT-MODEL.md) for what is protected, from whom, and what is out of scope. Known gaps are listed in [known limits](docs/guide/known-limits.md).

## Bounty

No bounty programme exists. Reports are credited, not paid. See [governance](GOVERNANCE.md).

- Apps are data only: A2UI components, a fixed set of actions and pure functions. Nothing is evaluated as code.
- Every native call is checked against the app's declared permissions (`gate()` in `packages/runtime/package.ts`). The consent screen shows the same list.
- `fetch`, `Embed` and `Lottie` reach only the `https` hosts the app declares.
- Publisher signatures are ed25519 (`packages/sync/sign.ts`). Devices pin the first publisher key per app.
- Sync is AES-GCM. The key comes from the sync code (Argon2id, then labelled HKDF), or, once you turn on device keys (Settings › Devices), from a random content key that each device holds wrapped to its own key, so a lost device can be removed without a new code on every device (`packages/sync/devicekeys.ts`). A recovery key can be printed; there is no escrow. The relay stores only ciphertext.
