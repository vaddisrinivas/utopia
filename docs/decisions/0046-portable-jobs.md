# ADR 0046: Portable jobs: a CloudEvents envelope around a pipeline run

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

The runner executes typed pipelines (`action.pipeline-run`, `packages/runner/pipeline.ts`: resume, cancel, idempotent sends). A heavy step (a model, a big export) should run on a stronger device the person owns, even when the sender is offline by the time it finishes.

## Decision

- **`job.envelope`** is a CloudEvents 1.0 structured event: `specversion`, `id`, `source` (sender device), `type` (`utopia.job.run` / `utopia.job.result`), `time`, `subject` (the pipeline), plus extension attributes `to` (target device key), `idempotencykey`, `attempt`, `deadline`. `data` is the run input; a `result` event carries an `action.pipeline-run` record. Over the relay `data` is replaced by `sealed`.
- **Sealed to the target device key** (sender signs, target decrypts): the relay carries ciphertext only ([ADR 0020](0020-relay-never-trusted.md)). The relay holds a job like any mailbox row: bounded size and age.
- **Idempotent:** a run is keyed by `idempotencykey`; a second delivery returns the first result and runs nothing (the existing `sent` map does the same inside a run). **Resumable:** `resumeFrom` names a step; the pipeline record already holds each step's output.
- **Runner queue:** accepted → running → done | failed; a failure retries with backoff up to `maxAttempts`, then goes to a **dead letter** list the person can see and retry. Nothing is dropped silently.
- **Consent:** the target runs a job only for senders in its device ring and with a token for the capabilities used ([ADR 0047](0047-capability-tokens-and-egress.md)); every step is a capability call ([ADR 0041](0041-capabilities-as-tools.md)).

## Why

CloudEvents gives a standard envelope with ids and types, so jobs can later arrive from webhooks or other systems unchanged.

## Standard and library considered

CloudEvents 1.0 (JSON format), JSON-RPC, Temporal/BullMQ/Inngest job queues, AWS SQS dead-letter model, MCP tasks. Library: `cloudevents` is not needed for a five-field envelope; zod validates it. The queue is the runner's existing store.

## Why no better way

Hosted queues need a server. BullMQ needs Redis. MCP tasks (experimental) track one call, not a sealed hand-off between devices. The envelope is a standard; the queue is about a page of code over the runner store.

## Alternatives considered

- A bespoke job format: nothing else could produce or read it.
- Run on the relay: breaks "the relay is never trusted".

## Consequences

`packages/runner` gains `queue.ts` later; relay gains a sealed `/jobs` mailbox (same limits as `/signal`). `action.pipeline-run` is unchanged.

## Update 2026-12-27

`packages/runner/pipeline.ts` is removed: nothing ran a pipeline, and no released version saved one. The published shapes `job.envelope` (read by `packages/sync/jobs.ts`) and `action.pipeline-run` are unchanged.
