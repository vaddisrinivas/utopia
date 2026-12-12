# ADR 0009: Libraries over handwritten code, and no feature deletions

- Status: Accepted
- Date: 2026-12-09 (from the commit history)

## Context

Hand-written codecs, crypto, parsers and protocol clients are costly to keep correct and secure. The owner's rule through December: the core should be tight, and everything else a maintained library wrapped thin, or an optional extension.

## Decision

Before building, research existing libraries and standards, then plan. Prefer a maintained library at its latest stable version, wrapped thin, over our own code. The core stays the shell, runtime, the data channel and permission gate, sync and the action registry. A second rule limits the first: **no feature may be lost**. A library swap that would drop a behaviour (as the first TinyBase attempt would have) is not made until the behaviour is kept. Tool ids stay stable because apps reference them.

## Why

- Less code means fewer bugs and faster upgrades, and maintained libraries get fixes we would otherwise write.
- The no-deletions rule protects people who depend on features and keeps swaps honest: they are judged on parity, not on size.

## Alternatives considered

- **Keep everything in-house**: full control, large maintenance load.
- **Swap on line count alone**: rejected after the TinyBase and `@a2ui/web_core` assessments showed lost features or heavy cost (see [core in 2,000 lines](../design/core-2k.md)).

## Consequences

- Platform 2.0 (release 2.0.0) moved sync, MCP, OAuth and PDF/OpenPGP to libraries.
- Some tools were dropped when no library existed (see [coverage](../tools/COVERAGE.md)).
- Contributors are asked to follow this: [contributing](../../CONTRIBUTING.md).

[All decisions](index.md)
