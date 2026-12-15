# Security

Back to the [maintainer guide](index.md).

## Documents

- [Threat model](../THREAT-MODEL.md): what is protected, from whom, and which mechanism answers each threat, with code locations. Read it before changing the gate, signing, sync or any loader.
- [SECURITY.md](../../SECURITY.md): what counts as a vulnerability and how to report (a private GitHub advisory, never a public issue).
- [Privacy dashboard design](../design/privacy.md): what is logged per app and shown to the user.

## Mechanisms and where they live

| Mechanism | Where | Decision |
| --- | --- | --- |
| Apps are data, checked before install | `check()` in `@utopia/spec`, re-exported by `packages/runtime/package.ts` | [ADR 0002](../decisions/0002-json-apps-not-code.md) |
| Permission and host gate on every native call | `gate()` in `packages/runtime/package.ts` | [ADR 0002](../decisions/0002-json-apps-not-code.md) |
| Consent screen | `src/app/app/[id].tsx` | |
| ed25519 signing, publisher pinning | `packages/sync/sign.ts`, `scripts/sign.mts`, `scripts/publish.mts` | [ADR 0016](../decisions/0016-apps-on-their-own-branch.md) |
| End-to-end encrypted sync | `packages/sync/vault.ts`, `crdt.ts`, `sync.ts` | [ADR 0005](../decisions/0005-end-to-end-encryption.md) |
| Secrets in Keychain, Keystore or an encrypted web store | `packages/native/secrets*.ts` | |
| Web content policy (one outside script, Google sign-in, loaded only on demand) | `scripts/pwa.mjs` | |
| Regex and expression caps | `check()` | |
| MCP server bearer gate | `packages/runner/mcp.ts` | [ADR 0011](../decisions/0011-mcp-sdk.md) |

## Keys

- **Publisher key** (`.utopia-key`): signs the catalog. Local only, never committed, not in CI. Recovery and rotation are described in [Publisher keys](../guide/publisher-keys.md). If it leaks, rotate and re-sign.
- **Android upload keystore**, **Apple team and Developer ID**, **notary profile**: owned by the maintainer, supplied through environment variables or CI secrets, never stored in the repo ([store checklist](../STORE-CHECKLIST.md)).
- **OAuth client ids** are not shipped ([ADR 0013](../decisions/0013-no-baked-oauth-client-ids.md)).

## Triage a report

1. Reproduce with a crafted app file or a sync trace. Most issues are an app doing more than its consent screen said, a tampered update installing, or plaintext leaving the device.
2. Fix with a test that fails before and passes after. Add the row to the threat model if the class is new.
3. Ship through the normal gate; for a serious issue, a fast release is allowed, but the device checks still run.
4. Credit the reporter if they want it.

## Checks that guard it

`npm audit --audit-level=high` (CI), the licence gate, `test/schema.test.ts` (schema equals code), the signing and sync tests, and the check that the parity debug screen cannot reach the Pages build.
