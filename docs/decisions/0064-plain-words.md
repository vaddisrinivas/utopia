# ADR 0064: Pop-ups and errors use plain words; developer detail only in debug

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

Explain pop-ups, errors and conflict rows show names like `PRESET_BASE`, capability ids, stack text and schema paths. A person who is not a developer cannot act on them. The 2.6 checks found a no-AI chat message and an explain pop-up that read as code.

## Decision

1. Every message a person sees (pop-up, toast, banner, explain sheet, conflict row, error) is plain words: what happened, what it means for them, what they can do. No ids, paths, stack traces, error class names or JSON.
2. Developer detail travels in a separate `debug` field of the result (`Result.debug`, [ADR 0065](0065-action-engine-v2.md)) and shows only when Debug is on (Settings → This device → Debug) or in logs.
3. Every error code maps to one plain sentence per language; an unmapped code shows a generic sentence, never the raw text.
4. Without AI, features say so plainly ("This needs an AI helper. Set one up in Settings → AI.") instead of failing silent or showing a technical error.
5. A test lints user-facing strings for code-looking tokens (dotted ids, camelCase, `Error:`, `{`).

## Why

Plain words are accessible and the quality bar is "no mediocre". One field split keeps detail for developers without leaking it to everyone else.

## Alternatives considered

- Show detail behind a "more" link for everyone: still shown to non-developers, and hard to lint.
- Translate raw errors with AI at runtime: slow, offline fails, nondeterministic.

## Consequences

- L01 (owns `packages/ai/`, `packages/runtime/explain*`, `packages/sync/conflicts.ts` text) fixes the no-AI message, the explain pop-up and conflict rows.
- L06 (`packages/runtime/capabilities.ts`) returns `text` plain and `debug` separate.
- L48 (`apps/system/conflicts*`) shows only plain row text.
- New lint test under `packages/runtime/`; strings live with the existing translation files (union-merge).
