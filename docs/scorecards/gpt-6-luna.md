# Real-model scorecard: gpt-6-luna (Azure), 2026-12-17

Run: `npm run eval:apps -- --provider azure --model gpt-6-luna --tier all --mode both --attempts 1` (45 prompts x guided + freehand = 90 builds, 68 judge calls, 158 model calls; judge = same deployment). Raw: `eval/results/gpt-6-luna/scorecard.{md,json}`, `eval/results/LEADERBOARD.md`.
Cost is an estimate at the assumed $5/$30 per million tokens (price unknown), judge tokens excluded: about $12.39 total, under the $15 cap. One attempt per prompt (a 2-attempt first run was stopped at 5 prompts: freehand cost ~$0.50 per prompt and would have passed the cap).

Findings:
- Guided passes 5/45 (11%), p50 6 s, $0.14 per pass. Freehand passes 3/45 (7%), p50 63 s, p95 120 s, $3.89 per pass.
- Every guided app is valid (check clean) but coverage is 15-86%: the guided spec misses checklist features beyond tier 1.
- Freehand output is often unparseable (valid 31/48 only on tiers 1-5 and 2/11 on tier 6); one seen failure is truncated JSON ("Expected ',' or ']'").
- Highest tier passed: guided 1, freehand 0.

| tier | mode | passed | valid | avg coverage | avg lint | avg repairs | avg s | tokens in/out | $ |
|---|---|---|---|---|---|---|---|---|---|
| 1 A single list | guided | 4/6 | 6/6 | 86% | 0.0 | 0.0 | 5 | 3870/1982 | 0.079 |
| 1 A single list | freehand | 1/6 | 3/6 | 27% | 0.0 | 0.0 | 41 | 82878/25903 | 1.192 |
| 2 Relations and rules | guided | 0/6 | 6/6 | 29% | 0.0 | 0.0 | 6 | 3941/2740 | 0.102 |
| 2 Relations and rules | freehand | 0/6 | 3/6 | 10% | 0.0 | 0.0 | 66 | 82949/40262 | 1.623 |
| 3 Workflows, states and reminders | guided | 0/6 | 6/6 | 43% | 0.0 | 0.0 | 7 | 3956/2227 | 0.087 |
| 3 Workflows, states and reminders | freehand | 0/6 | 6/6 | 28% | 0.0 | 0.0 | 75 | 82964/43600 | 1.723 |
| 4 Multi-screen with sessions, sharing and permissions | guided | 1/8 | 8/8 | 50% | 0.0 | 0.0 | 7 | 5278/3636 | 0.135 |
| 4 Multi-screen with sessions, sharing and permissions | freehand | 0/8 | 4/8 | 20% | 0.0 | 0.0 | 75 | 110660/56115 | 2.237 |
| 5 Demo-grade | guided | 0/8 | 8/8 | 44% | 0.0 | 0.0 | 7 | 5337/3963 | 0.146 |
| 5 Demo-grade | freehand | 0/8 | 5/8 | 15% | 0.0 | 0.0 | 87 | 110681/72141 | 2.718 |
| 6 3D, AR and games | guided | 0/11 | 11/11 | 15% | 0.0 | 0.0 | 6 | 7182/4576 | 0.173 |
| 6 3D, AR and games | freehand | 2/11 | 2/11 | 18% | 0.0 | 0.0 | 42 | 152495/46980 | 2.172 |

## Success, latency, cost

| mode | passed | success | p50 s | p95 s | $ total | $ per pass |
|---|---|---|---|---|---|---|
| guided | 5/45 | 11% | 6 | 9.1 | 0.722 | 0.1443 |
| freehand | 3/45 | 7% | 62.7 | 120.1 | 11.664 | 3.8878 |
| all | 8/90 | 9% | 7.8 | 114.8 | 12.385 | 1.5481 |

Total: 652191 tokens in, 304125 out, about $12.39.

## EV1 subset rerun

Not a full rerun; the headline table above is unchanged. 21 of the 45 freehand prompts that failed (same prompts, `--mode freehand --attempts 1`, same deployment), after our-side fixes (JSON error context in repairs, `about.reasons` contract line, one "build it anyway" follow-up after a talk reply; the follow-up fix landed after this rerun and is untested live).
- Before on these 21: 0 passed. After: 1 passed (t1-runs), 9 valid apps, est. $4.85 (assumed $5/$30, judge excluded; over the $4 cap, stopped before the 22nd prompt).
- Failure classes in the original 21: invalid JSON 5, schema error 8 (7 `about.reasons`), talk with no app 8.
- After: talk 5 (the follow-up was not in this run's effective path at attempts 1: the capped model repeated its talk reply), schema/format errors 7 (Scene3D, game, ARScene, about.nonGoals, one JSON syntax), 8 valid but unmet checklist (plus 1 pass).
- Root cause behind most "valid but 0 coverage" apps: `--attempts 1` allows no repair round, so generate fell back to the guided plain list (`entries` list only). A fair freehand score needs `--attempts 3`.
