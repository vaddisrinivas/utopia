# Privacy dashboard (N15)

A per-app view in **Settings → Privacy** answering three questions, each with a way to revoke:

1. **What it read** — the device permissions it used.
2. **What it called** — the outside services it reached (connector / MCP calls).
3. **Who it shared with** — its live shared-data space (Y13/P32), and its publishes (N10) once present.

Everything shown is read from value-free, on-device logs. Nothing here syncs, backs up or leaves the device.

## What it read — reuses the existing use log

Reads were already tracked before N15, in `packages/runtime/perms.ts`: `checkNative` logs `{app, perm, at}` (no
arguments, no values; capped at 500) on every allowed native call, and `perms.week(id)` counts them per
permission over the last week. The view reuses the `Permissions` component (`settings/permissions.tsx`): one
switch per gated permission, plus "used … this week". **Revoke:** turn a permission off (`perms.allow(id, perm,
false)`) — the host then refuses those native calls.

## What it called — a new bounded connector/MCP call log

Added to `packages/runtime/connectors.ts`, around the one wrapper every call already passes through, `runAs`
(both the app path `runConnector` and the Workflows/watch path reach it; `callConnector` dispatches HTTP vs
MCP underneath, so one wrapper covers both transports):

- Stored under `localStorage["utopia:connlog"]`, newest first, **capped at 200** entries.
- Each entry is exactly `{app, account, op, at, ok}`:
  - `app` — the app id (or `"workflows"`).
  - `account` — the account key (`u.key`: a built-in id, or `"<app>.<id>"` for an app's own).
  - `op` — the operation name only.
  - `at` — timestamp.
  - `ok` — did the call succeed.
- **Never** the arguments, the response body, headers or any token. A refused call (not connected / not
  allowed) throws before the wrapper logs, so it adds nothing.

API: `connCalls(app?)` reads the log (optionally filtered), `forgetCalls(app?)` drops one app's entries or all.

**Revoke:** stop an app using an account — `allowApp(account, app, false)` — the existing connector-grant path.

## Who it shared with — live shares (and publishes)

Live shares are read with `library.shareOf(id)` (`packages/device/device.ts` / `shared.ts`): the view shows your
role, the relay's host, and how many people are on the space. **Revoke:** `library.leave(id)` — the owner
closes the space, a member leaves; the data stays on the device. This is the same path the Share sheet uses.

Publishes (N10, `packages/sync/publish.ts`) were **not in this branch's base** (master advanced after the cut),
so the view surfaces shares only. Wiring a per-app "published as …" row with an unpublish control is a small
follow-up once N10 lands — the layout already has a slot for it next to the share row.

## Data assembly

`appPrivacy(id, reads, calls, share)` in `connectors.ts` is pure (no shell, no device): it filters the log to
one app, derives the distinct accounts it reached, and carries reads and share facts through. The shell
(`src/shell/settings/privacy.tsx`) gathers the live inputs and renders; the pure function is unit-tested on
its own.

## Tests

- `test/connectors.test.ts` — the log records `{app, account, op, ok}` newest-first for success and failure;
  stores no argument, response or token; caps at 200; a refused call adds nothing; `forgetCalls` clears.
- `test/privacy.test.ts` — `appPrivacy` keeps only the app's calls in order, lists distinct accounts, and
  passes reads/share through.
