# ADR 0017: Tools load on demand, and move to their own branch

- Status: Accepted (shipped in 2.1.0, 2026-12-11)
- Date: 2026-12-07 (from the commit history)

## Context

The 1,115 built-in tools (PDF, images, audio, crypto, data formats) are large. Bundled into the start-up code they weighed 2.5 MB for the layout alone.

## Decision

Done: tools live in `packages/tools` and plug in through one hook (`src/utopia/toolhost.ts`) and one import; the core no longer imports them. The app starts with their list (`packages/tools/list.json`) and fetches a tool's code the first time one runs. On phones they run in a hidden web view, off the UI thread. In progress: carrying the tool apps and code on their own branch, loaded on demand like the apps catalog ([ADR 0016](0016-apps-on-their-own-branch.md)), so the core repo stays small. Treat the branch layout as not final.

Shipped in 2.1.0: the tool source, tests and build scripts live on the `tools` branch. The app keeps the list and catalog (`packages/tools/list.json`, `catalog.json`), so every tool shows with no download; the first time a tool of a family runs, `src/utopia/toolload.ts` fetches that family from `<site>/toolpack/`, checks the signed index and the file's sha256, keeps it for offline use, and runs it. Contributors lay the branch over a checkout with `npm run tools:dev`. The assistant's JS sandbox stays in the app (it runs in Hermes with host callbacks).

## Why

- Start-up cost does not grow with the number of tools (the web start-up bundle dropped from 2.5 MB to 0.4 MB).
- The core stays tight, in line with [ADR 0009](0009-libraries-over-handwritten-code.md).

## Alternatives considered

- **Bundle everything**: slow start, big downloads.
- **Drop most tools**: loses features.

## Consequences

- A test keeps the list in step with the tools; the tools workspace has its own dependencies ([ADR 0008](0008-npm-workspaces.md)).
- Until the branch move lands, tools remain in this repo.

[All decisions](index.md)
