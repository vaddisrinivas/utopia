# ADR 0002: Apps are JSON data, never code

- Status: Accepted
- Date: 2026-12-06 (from the commit history)

## Context

Utopia apps are shared as files, links and QR codes between strangers. If an app could run JavaScript or native code, installing one would be as risky as installing a program.

## Decision

An app is data only: A2UI components, a fixed set of actions (`set`, `add`, `remove`, `patch`, `toggle`, `inc`, `reset`, `go`, `back`, `if`, and more), and pure functions. Nothing in an app is evaluated as JavaScript. Every device feature goes through one gate that checks the declared permission, and `fetch` reaches only `https` hosts the app lists. A static check (`check()`) refuses a bad file, with limits on file size, data size, action count and nesting depth. A consent screen lists everything an app asks for before it runs.

## Why

- The risk of a shared app is bounded by its consent screen, so the screen can be honest.
- One runtime, one gate and one check cover all apps, instead of a sandbox per app.
- AI-generated apps are as safe as hand-written ones.

## Alternatives considered

- **Sandboxed JavaScript (iframe, QuickJS)**: flexible, but a sandbox escape is a device compromise, and the surface to audit is large.
- **Review-and-sign only**: scales poorly and does not help apps shared peer to peer.

## Consequences

- Some things cannot be written as an app: anything that needs arbitrary computation. Those become new ops, components or native features owned by Utopia (see [how to add one](../contributor/adding.md)), or built-in tools.
- Signing and publisher pinning ([publisher keys](../guide/publisher-keys.md)) answer *who* made an app; the data-only rule answers *what it can do*. See the [threat model](../THREAT-MODEL.md).

[All decisions](index.md)
