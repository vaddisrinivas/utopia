# P001: 1.x long-term support scope and non-goals (draft)

**Status: draft, owner decides.**

## What "LTS" would mean for 1.x

- Security fixes for the 1.x line for **12 months** after the next major release (proposed).
- Fixes for data loss and sync corruption, for the same period.
- No new features on 1.x. New features go to the next minor on `main`.
- The app format `utopia.v` 1 keeps working on 1.x builds for that period (see [spec versioning](../spec-versioning.md)).

## Non-goals (proposed, for the owner to confirm)

- **No hosted Utopia server or accounts.** Local-first, no server ([ADR 0003](../../decisions/0003-local-first-no-server.md)).
- **No Windows or Linux native app** in 1.x ([H055 draft](H055-windows-linux-desktop.md)).
- **No code inside apps.** Apps stay JSON data ([ADR 0002](../../decisions/0002-json-apps-not-code.md)).
- **No passkeys by default** on the web ([ADR 0014](../../decisions/0014-no-passkeys-by-default.md)).
- **No compatibility promise for sync between old and new builds** ([sync format](../sync-format.md#compatibility-statement-owner-2026-12-12)).
- **No bounty programme** ([W001 draft](H006-W001-audit-pack.md)).
- **No time-in-app or usage analytics.**
- **No paid support or SLA** beyond the [service targets draft](../slo.md).

## Decision

_Owner to write here: the 12 months, each non-goal kept or dropped, date._
