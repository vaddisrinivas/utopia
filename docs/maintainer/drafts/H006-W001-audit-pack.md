# H006 and W001: audit scope pack and bounty terms (draft)

**Status: draft, owner commissions and pays.** No firm is contacted by this draft.

## Audit scope (H006)

**In scope**

1. App-file checker and gate: `check()` in `packages/spec`, `gate()` and permissions in `packages/runtime/package.ts`.
2. Publisher signing and pinning: `packages/sync/sign.ts`, `scripts/sign.mts`, `scripts/publish.mts`.
3. Sync crypto and merge: `packages/runtime/session/sync.ts`, `crdt.ts`, `packages/sync/sealed.ts`. Key derivation v2 ([sync format](../sync-format.md)).
4. OAuth via expo-auth-session: `packages/runtime/oauth.ts`.
5. MCP server bearer gate and connector send: `packages/ai/mcp.ts`, `mcpHttp.ts`, `packages/runtime/connector.ts`.
6. Mac bridge: `desktop/mac/bridge.swift`, `desktop/mac/ops/`.

**Out of scope**: third-party tool libraries (CyberChef, pdf.js and others, except how they are loaded), the marketing site, the relay's operating environment.

**Materials for the firm**: [threat model](../../THREAT-MODEL.md), [known limits](../../guide/known-limits.md), [sync format](../sync-format.md), [security](../security.md), a test build, a test catalog with a test key (never the real `.utopia-key`), and a list of the audit rows already open.

**Questions to ask**: can an app exceed its consent screen; can a tampered update install over a pinned publisher; can the relay learn plaintext or the key; does the Argon2id/HKDF path match the spec.

## Bounty terms (W001)

**Status: draft.** The current [SECURITY.md](../../../SECURITY.md) says reports are credited, not paid.

If the owner chooses a bounty, proposed terms:

- Scope is the in-scope list above. Reports against out-of-scope items are not paid.
- Payment amounts are set by the owner per severity. No amounts are published until funded.
- No payment to anyone under sanctions, or where payment is not lawful.
- Safe harbour: good-faith testing on your own devices and test catalogs only. No testing of other people's data.

## Decision

_Owner to write here: audit yes or no, firm, budget; bounty yes or no, amounts._
