# ADR 0006: Expo and React Native: one codebase for four platforms

- Status: Accepted
- Date: 2026-12-06 (from the commit history)

## Context

The aim was the same apps on iPhone, Android, the Mac, Windows (browser) and the web, built and maintained by one person with AI help.

## Decision

One TypeScript codebase on Expo (React Native, expo-router) for iOS, Android and the web. Native behaviour is configured in `app.json` and config plugins; `ios/` and `android/` are generated and never edited by hand. The Mac app is a separate thin Swift shell around the web build ([ADR 0007](0007-swift-mac-shell.md)). Platform splits use `.web.ts` / `.native.ts` files.

## Why

- One renderer, one runtime and one test suite instead of four.
- Expo modules cover most device features; config plugins cover the rest.
- The web app is a first-class install (PWA), so Windows and Linux work too.

## Alternatives considered

- **Native apps per platform**: best fidelity, four codebases.
- **Flutter**: one codebase too, but a smaller JavaScript/TypeScript ecosystem for the libraries Utopia leans on (see [ADR 0009](0009-libraries-over-handwritten-code.md)).

## Consequences

- Expo SDK upgrades are breaking each time; [Renovate](../maintainer/dependencies.md) groups them and CI gates them.
- Some features differ by platform; each guide page says what works where.

[All decisions](index.md)
