---
title: Agents Studio
summary: Save agents with a goal, tools and schedule, and run them from one app.
---

# Agents Studio app (WR5)
## Agents Studio app (WR5)
- "+ Agent" saves name, goal, tools (grants) and schedule (Hourly/Daily/Weekly).
- "Run" on a row is a real run (WR6): native `agent` `{do:"run"}` -> `runAgent` (`packages/runner/agents.ts`) -> the runner's job exec (caller `job`). It runs every exact tool in "May do" in order (`runAgentAll`; one ledger record and one budget call each), stopping at the first refusal or failure. A tool outside the list is refused. The native path passes `needsApproval` (`tapped` from `packages/runtime/guard.ts`), so send/delete/pay/share steps wait in the Inbox on phones. The `every` tick (native `background`) runs due agents the same way and writes the ledger. `calls` is the daily call budget (0 = none allowed); the run after it is refused. A tool that needs approval waits in the Inbox.
- Run history is the runner ledger (`packages/runner/runs.ts`, source `agent`), read with native `agent` `{do:"history"}`; "Refresh history" reloads it.
- Saving an agent asks the `background` native for an hourly `tick` action; `tick` runs every agent that is on and past its `every` (Hourly, Daily, Weekly, Monthly) since its last run.
- Catalog apps cannot use `/$sys` capabilities (system apps only), so this is a native with the `background` permission.
