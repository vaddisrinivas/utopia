# ADR 0104: Load tests, disaster recovery and monitoring are three small local scripts, not hosted services

- Status: Proposed (golden-alpha lane R27B; owner away)
- Date: 2026-12-20

## Context

The relay already serves `/health` and Prometheus-text `/metrics` (scripts/relay.mts); the runner serves `/health` on 127.0.0.1 (packages/runner/health.ts). Nothing measured load, proved a backup restores, or alerted on a down service. BK-062 asks for these with no hosting.

## Options

1. A hosted monitor and load service (paid, outside the machine).
2. k6/Prometheus/Grafana stack in Docker.
3. Three scripts over what exists: `scripts/load.ts` (fetch, p50/p95/p99), `scripts/dr-drill.sh` (tar, restore to scratch, `diff -r`), `scripts/monitor.sh` (curl the health URLs, macOS notification on failure).

## Decision

Option 3. No dependencies, no listening ports, nothing leaves the machine. Scheduling is the owner's cron/launchd line; `/metrics` stays the hook for a Prometheus later (option 2 is not closed).

## Consequences

- Load numbers are one machine against localhost: a regression signal, not a capacity claim.
- The drill proves the archive round trip of a directory, not a restore into a running relay.
- ~60 LOC of scripts; backward compatible, additive.
