# ADR 0105: Shared compute, federation and multi-person AR: reuse the relay, rooms and scene format; one small AR slice

- Status: Proposed (golden-alpha lane R27C; owner away)
- Date: 2026-12-20

## Context

Three long-tail items (BK-062, BC-022). What exists: the relay stores sealed spaces, forwards jobs (`POST /job/:id`) that a runner drains and answers sealed (packages/runner/node.ts); live rooms carry JSON between people (`packages/sync/live.ts`, contract `game.live`, its `say`/`tell` carry any JSON); scenes have a format with poses, anchors and persistence (ADR 0072, packages/scene); `Embedder` takes a remote model by design (ADR 0066, 0101). What does not exist: any device-to-device compute offload for a model, any relay-to-relay link, any shared coordinate frame.

## Options

1. Build all three as services (compute pool, federated relays, cloud anchors).
2. Decide each in one line and build only the part that needs no owner, no device and no contract change.
3. Defer all.

## Decision

Option 2.

- Shared compute: the runner job channel is the transport; the first client is a remote `Embedder`. Not built here: it needs a runner on a second machine to prove (owner step).
- Federation: not relay-to-relay. A person's devices already sync through any relay or Nostr; federation is a client listing more than one relay for one space. Not built; revisit if a use needs servers to talk to each other.
- Multi-person AR: people agree on one shared anchor and send poses relative to it, inside a live room's `say` payload. Built: `packages/scene/shared.ts` (`toShared`, `fromShared`, `presence`, `readPresence`, ~20 LOC), pure maths plus a validated payload. No contract, wire format or core file changes.

## Consequences

- The slice does not resolve an anchor on a device (QR, image, ARKit/ARCore cloud anchor) and has no viewer: both are device-gated and owner-verified. Until then it is unproven on glasses or phones.
- No payload rate limit here: the live room's own `bucket` and `MSG_MAX` apply.
- Backward compatible: additive file; nothing in core is touched.

## Update 2026-12-27

`packages/scene/shared.ts` (the shared-anchor maths) is removed: no screen used it. The payload shape above still stands for whoever builds it.
