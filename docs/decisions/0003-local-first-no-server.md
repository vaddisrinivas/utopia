# ADR 0003: Local-first: no Utopia server

- Status: Accepted
- Date: 2026-12-06 (from the commit history)

## Context

Most app platforms run a company server that holds user data and accounts. That costs money, creates a target, and ties the product's life to the company.

## Decision

Data lives on the device. Utopia runs no account system and no data server. Sync, when you want it, goes through relays that only see ciphertext (public Nostr relays by default, or your own), a folder, or a cloud drive you own. AI calls go from the device straight to the provider you chose with your own key. An optional self-hosted [runner](../guide/runner.md) keeps schedules going when no device is awake.

## Why

- Privacy follows from the architecture, not a policy.
- No server to run, pay for, breach or shut down.
- The apps work offline.

## Alternatives considered

- **Accounts and a hosted backend**: easier cross-device sync and sharing, but a permanent cost and trust burden.
- **Only a local app**: simplest, but no second device.

## Consequences

- Things a server does easily (background work while closed, push) need other answers: platform background tasks, the optional runner, and "when you open it" on the web. [What works where](../guide/devices.md).
- Losing every device and the sync code loses the data unless a backup or folder exists. Settings shows the code to write down.
- See [storage](../guide/storage.md) and [Everywhere](../design/everywhere.md).

[All decisions](index.md)
