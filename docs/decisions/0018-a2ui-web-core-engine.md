# ADR 0018: Adopt @a2ui/web_core as the surface engine

- Status: Deferred (built on branch `lane/A3`; not shipped)
- Date: 2026-12-08 (from the commit history)

## Context

Utopia has its own A2UI processor, JSON Pointer and expression code (`src/a2ui/`). An assessment on 2026-12-08 ([core in 2,000 lines](../design/core-2k.md)) found `@a2ui/web_core/v1_0` throws at load without a DOM (it extends `HTMLElement`), so it could not load on Hermes; the deep subpaths did load but cost 437 KB and a second zod, and porting around 70 functions to its catalog API was not a win. It was not adopted then.

## Decision

Platform 2.0 re-opened it: adopt the maintained engine behind one small adapter, keep Utopia's own `check()` (it rejects bad files before the engine sees a message), and keep `src/renderer/` as the presenters. It is time-boxed: if the engine cannot run under React Native, or the golden tests cannot stay identical, keep ours and record exactly why. Status: in progress; the in-repo processor is what ships today.

Status, 2026-12-11: the engine swap is built on `lane/A3` and every app renders identically on the web (1025/1025), but it adds about 46 lines instead of removing code, several functions stay ours (formatString, validators, number and date formatting, openUrl), and it hasn't run under Hermes on phones. It waits for a phone check and a web_core 1.x release.

## Why

- A protocol engine maintained by the protocol's authors follows spec changes for free, which is the point of [ADR 0001](0001-a2ui-app-format.md) and [ADR 0009](0009-libraries-over-handwritten-code.md).
- The no-feature-lost rule makes the golden tests the judge.

## Alternatives considered

- **Keep our engine**: the current state; more code to own.
- **a2ui-react-native-renderer**: to be evaluated, adopted only if it removes code.

## Consequences

- Until it lands, this ADR records intent, not behaviour. Update its status here when it ships or is dropped.

[All decisions](index.md)
