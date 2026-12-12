# ADR 0001: A2UI v1.0 is the app format

- Status: Accepted
- Date: 2026-12-06 (from the commit history)

## Context

Utopia needed one way to describe an app's screens that a person, a program or an AI model can write, and that renders natively on iOS, Android, the Mac and the web. Inventing a UI description language would have meant owning its spec, its tooling and its documentation.

## Decision

An app is an [A2UI v1.0](https://github.com/a2ui-project/a2ui) surface (messages with `createSurface`, `dataModel` and `components`) plus one `utopia` block for what A2UI does not cover: id, icon, permissions, hosts, actions, computed values, lists, sharing. The A2UI schemas are vendored under `spec/a2ui-v1.0/`. Utopia's catalog adds its own components (charts, calendar, maps and more) on top of the basic one.

## Why

- A2UI is an open, declarative, data-only protocol, so it fits the "no code in apps" rule ([ADR 0002](0002-json-apps-not-code.md)) by construction.
- Models are good at emitting JSON that a schema can check, which is what makes AI-made apps safe to install.
- Following a public protocol means other generators and renderers can interoperate, and Utopia does not carry the whole spec burden alone.

## Alternatives considered

- **A custom DSL**: full control, but a parser, docs and tooling to maintain, and no free interoperability.
- **React Native or web code as the app**: powerful, but it is code, so every shared app could do anything. Rejected for safety ([ADR 0002](0002-json-apps-not-code.md)).
- **A web page per app (HTML/JS)**: needs sandboxing everywhere and cannot render natively.

## Consequences

- Apps are one JSON file each, small and diffable. The JSON Schema (`packages/spec/utopia-v1.schema.json`) and `check()` can reject bad files before install.
- Utopia depends on a young protocol: a newer A2UI may need an adapter. See [ADR 0018](0018-a2ui-web-core-engine.md).
- Features A2UI lacks (functions, actions, native ops) live in the `utopia` block and must be documented by Utopia itself: [app file reference](../reference/app-file.md).

[All decisions](index.md)
