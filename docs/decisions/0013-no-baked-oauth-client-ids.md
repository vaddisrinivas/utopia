# ADR 0013: No OAuth client ids baked into builds

- Status: Accepted
- Date: 2026-12-10 (from the commit history)

## Context

Google, OneDrive and Dropbox sign-in needs an OAuth client id registered by whoever ships the app. A shipped id ties every install to one registration and one owner's cloud console.

## Decision

Builds carry no OAuth client ids (not in `app.json`, not in `brand.json`). Settings keeps optional paste fields where anyone who registers their own id can enter it, so those features still work for them. Everything else must work with no id, preferring id-free paths: the system folder picker, MCP dynamic registration. The README documents how to register your own Google client.

## Why

- Nothing to leak, rotate or get rate-limited, and a fork needs no one else's registration.
- It keeps the no-server stance and the "no feature lost" rule: features stay, behind a field.

## Alternatives considered

- **Ship one id**: easy for users, but central and revocable.
- **Remove the features**: loses function.

## Consequences

- Sign in with Google and cloud backup are opt-in for people who add an id; the rest of Utopia does not need one.
- Forks follow [Make your own Utopia](../guide/fork.md).

[All decisions](index.md)
