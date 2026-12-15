# ADR 0044: One invite: a signed, sealed code for any session

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

[ADR 0032](0032-play-together-live.md) pairs live play with one code shown as QR and text; shared spaces use `utopia-share:` links (`data.share-link`); device pairing uses its own code (`devicekeys.ts`). All three do the same job: let one more device in, with the owner's approval, without trusting the relay.

## Decision

- **One `session.invite`** carries: session id, app, the role offered, `transport` need, a relay hint, who invites (public key), an expiry, a one-time nonce, and a signature by the inviter's device key. It never carries session data.
- **One way in, five ways to show it:** QR, short code, link (`utopia-invite:`), nearby (advertised over `utopia-nearby`) or a contact. They are the same bytes in different clothes.
- **Sealed:** the invite travels sealed with a key derived from the short code (ADR 0032's scheme: room id = hash of the code, everything in the mailbox sealed). The relay sees neither code nor contents. A link carries the sealed invite and the code in the fragment.
- **Short life:** default 15 minutes, once only for a role of `editor` or more, many times for `viewer`/`spectator` up to the session cap. The inviter can cancel; revoking a member is the existing `revoke`.
- **The owner approves** each join with the short check id, as now. An invite alone grants nothing past "knock".
- **Legacy:** `data.share-link` and the live code read as invites of `kind: list` / `play`; they are written in the new form once sessions land.

## Why

One code is one thing to teach, one place to harden (entropy, expiry, rate limit) and one QR scanner.

## Standard and library considered

UCAN invitations, Matrix invite events, Signal group links, WebAuthn-style challenge, `@noble/curves` (ed25519) and `@noble/ciphers` (XChaCha20-Poly1305) already in `package.json`. Short codes from `devicekeys.ts` (`codeBits`) stay.

## Why no better way

Magic links through a server would require accounts (ADR 0003). Bare public keys are unusable by hand. Reusing the ADR 0032 scheme costs no new crypto.

## Alternatives considered

- Keep a code per feature: three scanners and three sets of bugs.
- An invite that is itself a capability token ([ADR 0047](0047-capability-tokens-and-egress.md)): kept separate on purpose; approval turns an invite into a token.

## Consequences

`session.invite` is the contract; `shared.ts`, `live.ts` and `devicekeys.ts` call one `invite.make/open`. The QR format changes once; old QR/links keep opening.
