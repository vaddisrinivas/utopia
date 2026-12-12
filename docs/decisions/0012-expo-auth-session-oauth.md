# ADR 0012: OAuth through expo-auth-session

- Status: Accepted
- Date: 2026-12-11 (from the commit history)

## Context

Connectors sign in with OAuth 2 and PKCE (no client secret), added on 2026-12-08 with our own authorize/token handling, a web popup route and a `utopia://oauth` phone route.

## Decision

Use `expo-auth-session` for the PKCE flow and the code exchange, and keep what is Utopia's: the connector format, token refresh before a call and once on a 401, consent, and the "Reconnect X" state. `ipaddr.js` checks forwarded addresses.

## Why

- Redirect handling differs per platform; Expo's module already handles it.
- Less security-sensitive code of our own.

## Alternatives considered

- **Own flow**: what we had.
- **A hosted auth broker**: a server of ours, against [ADR 0003](0003-local-first-no-server.md).

## Consequences

- Services whose token call needs a client secret keep pasted tokens (GitHub, Notion).
- Client ids are never shipped: [ADR 0013](0013-no-baked-oauth-client-ids.md).

[All decisions](index.md)
