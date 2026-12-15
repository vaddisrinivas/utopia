# ADR 0021: Apps stay data-only

- Status: Accepted
- Date: 2026-12-12

## Context

Utopia runs apps that strangers share. [ADR 0002](0002-json-apps-not-code.md) made apps JSON data, never code. The outside review (lesson L1) found this true by design and asked for it to be a standing rule, so that new features do not reopen it, including the planned plugin API.

## Decision

- New capabilities reach apps only through **typed, permission-checked interfaces**: a named op, a declared permission, a host list, and a gate check ([ADR 0002](0002-json-apps-not-code.md), `gate()` in `packages/runtime/package.ts`).
- Apps never ship or receive generated or executable JavaScript: not as code, not as a string evaluated at run time, not as a template that becomes code. A capability is added in the shell and exposed as data, never as code inside the app.
- A plugin or extension API is accepted only if it declares its capabilities in a manifest that the consent screen shows.

## Why

- A data-only app cannot do more than its consent screen says ([threat model](../THREAT-MODEL.md)).
- Generated code is a second attack surface that the permission gate cannot see.

## Alternatives considered

- **Sandboxed code in apps (WebView or script).** Rejected: the sandbox becomes the trust boundary, and a web view with script is the thing the threat model avoids.

## Consequences

- The op registry and the gate stay the only way to add behaviour.
- Reviews of a new capability check that it is typed and gated, and that no code reaches the app.
