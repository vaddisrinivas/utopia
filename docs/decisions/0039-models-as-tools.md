# ADR 0039: Small models ship as tools, with one runner in the shell

- Status: Accepted
- Date: 2026-12-12

## Context

[ADR 0036](0036-thin-shell.md) says a release is needed only for new hardware or a new spec major, and that model weights update as data. Search by meaning (model2vec: a static table of word vectors, no network model) would make Find and the one box useful when the words differ ("reimbursements" finds the expense app). Larger models need a runtime on the device.

## Decision

- **A small model is a tool, not a release.** model2vec is the signed tools family `embed`, built on the `tools` branch. Its vectors are fetched on first use from our own tools location, checked like every family ([toolload](../../packages/runtime/toolload.ts): signed index, sha256), and kept for offline use.
- **`embed` capability** (not privileged, so any app may list it): `embed.text` (texts to unit vectors) and `embed.rank(query, items)` (items nearest the query first, and whether it was done `by` meaning or words).
- **Fallback is today's text match.** When the tool can't be had (first run offline, a phone without it, switched off by the publisher) `embed.rank` matches words, and the one box shows only its word hits. Find and the one box add meaning hits once the tool is on the device (`nearby`), never waiting for it.
- **The model runner is the one hardware piece.** `packages/ai/modelrunner.ts`: `load`, `run`, `unload`, with a web implementation first (WebGPU when the browser has it, WASM otherwise). The engine is the signed tools family `models`, so the shell holds only the interface and the backend choice. Phones report "Models don't run on this device yet" until their runner exists.
- **No keys, no other network.** Nothing is baked in; the only requests are for model files from our own published tools location (or its mirrors), through the same checked path as tools.

## Why

- Models change faster than releases. As tools they update as data, checked by the signature the app already trusts.
- Meaning search is an upgrade, not a dependency: the app is complete without it.
- One runner interface keeps the hardware part small and lets phones join later without changing a single app.

## Alternatives considered

- **Vectors in the app:** adds megabytes to every install and ties updates to releases.
- **A hosted embedding API:** needs a key and sends the user's words away.

## Consequences

- The `embed` and `models` families are built and signed on the `tools` branch; until they are published, everything falls back to words and the runner reports that models aren't available.
- A phone runner is a later hardware bridge behind this interface.

## Update 2026-12-27

`packages/ai/modelrunner.ts` is removed: no app, op or screen ever called it. The `embed` tool and its fallback are unchanged.
