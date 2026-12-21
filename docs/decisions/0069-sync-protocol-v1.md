# ADR 0069: Sync protocol v1: version negotiation, route racing, live text, encrypted blobs

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

Sync today (`packages/runtime/session/sync.ts`, `routes.ts`, `nostr.ts`, `crdt.ts`, `blobs.ts`) works but has no version handshake: an old and a new device can only fail or guess. Routes (nearby, relay, Nostr, cloud, runner) are tried in order. Text merges as whole values, files are sealed per name and stored in one provider, and there is no deprecation policy.

## Decision

Types are in `spec/v3/sync.ts`.

1. **Protocol v1 is the current wire format** named and frozen; `PROTOCOL = { current: 1, min: 1 }`. Each connection starts with `hello` (versions, features, device, workspace) and `welcome` (chosen version). The highest shared version wins; none shared gives a plain "update the other device" message ([ADR 0064](0064-plain-words.md)).
2. **Forward compatibility:** every message is an `Envelope` (`v`, `t`, `id`, `ts`, `body`); unknown `t` and extra fields are ignored and kept, never an error. Features are named strings, enabled only when both sides list them.
3. **Deprecation policy:** a version is announced deprecated (`Deprecation` record, shown in plain words) at least 2 releases before dropping; a dropped version is refused with the same plain message. Changing the format version still needs maintainer confirmation.
4. **Route racing (L47):** try all live routes, the first good answer wins, the rest are cancelled; the winner's round-trip is remembered to order the next race.
5. **Live text (L49):** yjs (spike: 42 ms merge, 28 KB gz, runs on Hermes; Loro rejected, WASM ~1 MB). Updates are sealed with the workspace key; cursors and comments ride awareness and are not stored. Conflicts never lose text ([ADR 0022](0022-history-and-conflicts.md)).
6. **Blobs (L50):** id = sha256 of the plaintext; chunked, each chunk sealed with a per-blob key derived from the workspace key; same id stored once (dedup); partial reads by chunk range; the provider sees only opaque names.

## Why

A handshake makes mixed-version devices safe, racing makes sync fast on bad networks, yjs and chunked blobs are the proven fits, and a deprecation clock stops silent breakage.

## Alternatives considered

- Version in the sync URL only: relays cannot negotiate features.
- Loro for text: smaller merge cost but WASM size and no Hermes support.
- Keep per-name sealed files: no dedup, no partial reads.

## Consequences

- L47 owns `packages/sync/net/` (negotiation, racing); L49 owns `packages/sync/text/`; L50 owns `packages/sync/blobs/` (today's `blobs.ts` becomes its legacy reader, read forever); L48 (`apps/system/conflicts*`) shows conflicts the CRDT cannot settle.
- Old v0 data stays readable; a migration test opens a v2.6.0 fixture.
- Adds the yjs dep once, in the shared lockfile commit.
