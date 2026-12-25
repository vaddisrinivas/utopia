# ADR 0114: Apps are data; `script` is sandboxed pure logic

- Status: Accepted by the owner 2026-12-22
- Date: 2026-12-21
- Related: ADR 0002, ADR 0021, ADR 0071

## Context
ADR 0002 and 0021 say apps ship no JavaScript. ADR 0071 allows sandboxed code. The `script` op sat between them and ran app text in an interpreter inside the app process's own JavaScript realm.

## Decision
An app is data. The one exception is `script`: a function body that gets `args` as JSON and returns JSON. It runs only in a fresh QuickJS realm (ADR 0071) with no host functions, a time limit and a memory limit. No engine, no run: there is no fallback. The assistant's `run` tool uses the same engine, with its API as host functions. The JavaScript Playground tool stays the person's own; apps and the assistant can't call it.

## Why
The boundary is a separate engine realm, not a list of forbidden names.

## Alternatives considered
- Harden the interpreter: every built-in it shares with the process is a way out.
- Drop `script`: shipped apps use it for logic that ops and functions can't express.

## Consequences
- Scripts have no `Intl`, timers or web APIs, and can't return a promise.
- Every `run` tool call is asynchronous and must be awaited.
- Phones: the `run` tool is off until the native engine can await a host call. `script` needs the native module in the build.
- The interpreter file stays while the `tools` branch's playground imports it.
