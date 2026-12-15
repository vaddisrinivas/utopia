# ADR 0010: OpenPGP as a separate LGPL asset, and a licence gate

- Status: Accepted
- Date: 2026-12-11 (from the commit history)

## Context

Utopia is under PolyForm Noncommercial 1.0.0 (see COMMERCIAL.md). The `openpgp` library is LGPL-3.0-or-later, which asks that the library stay replaceable. Everything else in the tools bundle is permissive (MIT, BSD, Apache, ISC) or MPL-2.0.

## Decision

`openpgp` is shipped unmodified as its own file, `public/tools/openpgp.min.mjs`, with its licence beside it, and loaded on first use through a same-origin module script (no eval, so the content security policy allows it). It is not part of our JavaScript bundle. `scripts/tools-licences.mts` lists every bundled package with its licence and fails on anything outside the allowed set (permissive, MPL-2.0, and asset-only LGPL).

## Why

- A separate file keeps the library replaceable, which is what the LGPL asks, without relicensing the app.
- The gate means a new dependency cannot bring in a copyleft licence unnoticed.

## Alternatives considered

- **Hand-write OpenPGP**: unsafe.
- **Drop the PGP tools**: loses features ([ADR 0009](0009-libraries-over-handwritten-code.md)).
- **Bundle it normally**: risks the licence obligation covering the bundle.

## Consequences

- The tool needs the asset served from the site root; an earlier eval-based loader broke every tool on the web and was replaced.
- Third-party terms: [third-party code](../tools/THIRD-PARTY.md); policy: [dependencies](../maintainer/dependencies.md).

[All decisions](index.md)
