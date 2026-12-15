# ADR 0047: Capability tokens for guests, sessions and devices, and one egress log

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

Permissions today are per app switches (`perms.ts`) and roles in shared spaces. A guest in a session, a paired device and a job sent from another device need "may do this, for this long" without a permanent grant. And nothing records what leaves the device: apps use `fetch` through several helpers.

## Decision

- **`auth.token`:** a UCAN-style token: `iss` (who grants), `aud` (who receives), `att` (a list of `{ with, can, nb? }`: a resource such as `session:<id>` or `cap:<name>`, an ability, optional caveats), `exp`, `nbf`, a nonce, proofs `prf` (the tokens it is derived from) and a signature by the issuer's device key. A token can only narrow what its proofs allow.
- **Used for** guests (a viewer for one session), sessions (a controller may send `btn` only), devices (a node may run jobs of one pipeline) and jobs ([ADR 0046](0046-portable-jobs.md)). Roots are the owner's device key; nothing is ever granted to "the relay".
- **Checked in the action engine** with the caller's consent ([ADR 0041](0041-capabilities-as-tools.md)): expired, wrong audience, widened or revoked tokens fail with one plain message. Short lifetimes (minutes to a day) replace revocation lists; the owner's ring can still revoke a device key.
- **One egress log:** every outbound request goes through one wrapped `fetch`. Each call writes an `egress.entry`: time, app, caller, host (never path, query or body), method, bytes out and in, status, and whether policy allowed it. Settings shows "what leaves this device", per app and per host, and can export it as CSV. It is local, bounded and never synced.
- **Policy first:** `hostAllowed`/`relayAllowed` run in the wrapper before the request; a denied call is logged too.

## Why

Scoped, expiring, signed tokens are the least privilege that works offline. One wrapped `fetch` is the only place an egress promise can be checked.

## Standard and library considered

UCAN 0.10, Biscuit, Macaroons, JWT, OAuth 2.0 token exchange, Zcap-LD; for logging OpenTelemetry HTTP semantics. Libraries: `@noble/curves` (ed25519) already present; no UCAN library (the JS ones track a fast-moving spec and pull large dependencies), so we take the token's shape and write the small verifier.

## Why no better way

JWT has no delegation chain; Macaroons need a shared secret; Biscuit needs its own language. UCAN's chain is public-key, offline and matches our device keys. For egress, wrapping `fetch` is the only complete hook short of a proxy.

## Alternatives considered

- Roles only: cannot express "this controller, this game, one hour".
- Log full URLs: puts private data in a log. Hosts are enough.

## Consequences

`tokens.ts` and `egress.ts` later; existing `fetch` helpers fold into the wrapper. A lint rule forbids a bare `fetch` outside it. `data.share-members` roles remain and are the owner-granted floor.
