# Service and quality targets

Back to the [maintainer guide](index.md).

**Status: draft.** These are proposed numbers. The owner confirms them before anything public points at them ([drafts](drafts/index.md)).

Utopia has no hosted service to measure. The targets below cover what the maintainer can control: releases, sync relays the maintainer runs, and security response.

| Area | Target (draft) | How it is measured |
| --- | --- | --- |
| Security report acknowledged | 3 business days | Advisory timestamps ([SECURITY.md](../../SECURITY.md)) |
| Critical security fix shipped | 14 days | Release date vs report date |
| Nightly device checks green | 90% of nights | [Devices workflow](ci.md#devices) history |
| CI on `main` green | 95% of runs | GitHub Actions history |
| Your-relay availability (if we run one) | 99% monthly | Relay health check from `scripts/relay.mts` |
| Sync round succeeds on a healthy network | 99% | Client-side count, not sent anywhere |

No time-in-app or usage metric is used for any target ([feature checklist](../contributor/feature-checklist.md)).
