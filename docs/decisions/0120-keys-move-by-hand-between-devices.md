# ADR 0120: Keys move by hand, from one of your devices to another

- Status: Accepted by the owner 2026-12-22
- Date: 2026-12-22
- Related: ADR 0108 (secrets stay on the device), ADR 0119

## Context
The owner asked for connectors, data, secrets and keys to work on every one of their devices (12-09), and later that secrets never go through the relay and are not stored on the web (12-20). ADR 0108 did the second half by removing secrets from sync. Nothing replaced the first half: every key and sign-in is typed again on each device.

## Alternatives considered
1. Nothing: type each key again. Safe, and the ask stays unmet.
2. Put a sealed vault back in sync. Rejected by the owner's 12-20 requirement: it goes through the relay.
3. A one-time hand-over between two devices next to each other, over the nearby channel that pairs devices today, with its own number check. **Chosen.**
4. A password manager (iCloud Keychain, Google Password Manager). They sync website logins, not arbitrary API keys, and do not cross Apple and Android.

## Decision
1. `giveKeys` and `takeKeys` beside `offerPair`/`acceptPair` in packages/sync/nearby.ts, on the same steps: commit, reveal, X25519, six digits typed by a person on one device and confirmed on the other. Knowing the sync code is not enough; the number is always asked.
2. The box key and the number use their own label (`utopia-keys-v1`), and the hello says `k: "keys"`, so a pairing message can never be read as a key message or the reverse. An older app refuses it.
3. Payload `{ v: 1, secrets, ai: { url, model }, mcpServers, connApps }`. Secrets allowed: `key`, `dav`, `drime`, `hook`, `google` (the person's own client), and `conn` entries that are plain keys, each with the host it is bound to. Under 16 KB; larger is refused in words.
4. Never moved: `sync`, `devices`, `watch`, `lock.*`, `share`, `googleRefresh`, `clouds`, and OAuth sign-ins in `conn`. A refresh token used by two devices can cut both off when the service rotates it. The receiving device lists these as "Sign in again".
5. The receiver sees names and hosts, never values, and picks. A key it already has stays unless the person picks the new one.
6. Local network only. No relay, no Bluetooth-only path, no file, no log. A browser tab has no nearby radio, so it is out.

## Why
It meets both asks: keys reach the other device, and no relay, file or cloud ever holds them. It reuses the pairing steps already in the app.

## Libraries compared
- @noble/curves 2.5.2 (MIT, installed, already does the pairing): reuse. **Chosen.**
- @hpke/core 1.10.1 (MIT, 2026-11), RFC 9180: the standard shape for this; adds a dependency for the one step we already have.
- age-encryption 0.4.0 (BSD-3, 2026-12): file encryption; fits a file hand-over, which is not proposed.
- FIDO Credential Exchange (CXF/CXP) moves passkeys and logins between password managers; it has no field for API keys.

## Consequences
A new exchanged message, versioned. Nothing stored changes. Two devices must be on one network and open. A person outside that types the key.
AI address and model still do not sync by themselves: a synced address would send this device's key to a changed host. They move only here, together with the key.
