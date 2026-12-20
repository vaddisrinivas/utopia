# App maker scorecard: claude-haiku-5-5

2026-12-19 · max 3 model calls per prompt · judge claude-haiku-5-5 (100 calls) · price unknown for claude-haiku-5-5: assumed $5/$30 per million tokens in/out; judge tokens 147279/19516 not included

**Highest tier passed:** guided 0, freehand 0, best of both 0 (most complex app passed: t7-farm-herd, 6 checklist items). A prompt passes when check() is clean, it opens and its add / edit / run scripts do not fail, and at least 80% of its checklist is met. A tier passes at two thirds.

| tier | mode | passed | valid | avg coverage | avg lint | avg repairs | avg s | tokens in/out | $ |
|---|---|---|---|---|---|---|---|---|---|
| 7 New families, new games and everyday apps (EVAL2) | guided | 21/50 | 50/50 | 67% | 0.0 | 0.0 | 2 | 77810/25735 | 1.161 |
| 7 New families, new games and everyday apps (EVAL2) | freehand | 16/50 | 50/50 | 69% | 0.5 | 0.2 | 8 | 392768/100156 | 4.968 |

## Success, latency, cost

| mode | passed | success | p50 s | p95 s | $ total | $ per pass |
|---|---|---|---|---|---|---|
| guided | 21/50 | 42% | 2.1 | 2.6 | 1.161 | 0.0553 |
| freehand | 16/50 | 32% | 2.2 | 46.8 | 4.968 | 0.3105 |
| all | 37/100 | 37% | 2.1 | 32.4 | 6.129 | 0.1657 |

Total: 470578 tokens in, 125891 out, about $6.13.

## Runs

| prompt | mode | pass | valid | lint | opens | add | edit | run | coverage | calls | unmet |
|---|---|---|---|---|---|---|---|---|---|---|---|
| t7-farm-herd | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-farm-herd | freehand | ✗ | ✓ | 1 | fail | n/a | n/a | n/a | 86% | 1 | tag |
| t7-farm-fields | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | lists, fit |
| t7-farm-fields | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 50% | 1 | lists, rel, block |
| t7-farm-yield | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-farm-yield | freehand | ✗ | ✓ | 1 | fail | n/a | n/a | n/a | 83% | 1 | money |
| t7-farm-feed | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | lists, add |
| t7-farm-feed | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 83% | 1 | lists |
| t7-gen-people | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 75% | 1 | fit |
| t7-gen-people | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | name, rel |
| t7-gen-sources | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | lists, fit |
| t7-gen-sources | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 20% | 1 | lists, rel, block, fit |
| t7-gen-reunion | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | lists, fit |
| t7-gen-reunion | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 80% | 1 | lists |
| t7-gen-stories | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | lists, fit |
| t7-gen-stories | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | rel, sched |
| t7-game-pairs | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | fit |
| t7-game-pairs | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | game, fit |
| t7-game-echo | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | fit |
| t7-game-echo | freehand | ✗ | ✓ | 0 | pass | fail | n/a | pass | 60% | 1 | game, fit |
| t7-sleep | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-sleep | freehand | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 2 |  |
| t7-coffee | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-coffee | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 60% | 1 | count, limit |
| t7-gifts | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-gifts | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 100% | 1 |  |
| t7-movies | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-movies | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 100% | 1 |  |
| t7-mileage | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-mileage | freehand | ✓ | ✓ | 0 | pass | pass | n/a | n/a | 100% | 3 |  |
| t7-wine | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-wine | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 100% | 1 |  |
| t7-allowance | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | lists |
| t7-allowance | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | lists, money, rel |
| t7-moods | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-moods | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 100% | 1 |  |
| t7-subs | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 75% | 1 | fit |
| t7-subs | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 67% | 1 | money, notify |
| t7-petvet | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | lists |
| t7-petvet | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | lists, rel |
| t7-classes | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 25% | 1 | lists, add, fit |
| t7-classes | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | lists, rel, rule, fit |
| t7-rentals | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | lists |
| t7-rentals | freehand | ✗ | ✓ | 1 | fail | n/a | n/a | n/a | 33% | 1 | lists, rel, rule, fit |
| t7-tutor | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 75% | 1 | lists |
| t7-tutor | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 67% | 1 | rel, money |
| t7-volunteers | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | lists |
| t7-volunteers | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | lists, rel, rule |
| t7-warranty | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-warranty | freehand | ✓ | ✓ | 0 | pass | pass | pass | pass | 80% | 1 | fit |
| t7-envelopes | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | lists, fit |
| t7-envelopes | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 50% | 1 | lists, rel, money |
| t7-hiring | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-hiring | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | state, need, name, fit |
| t7-tickets | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-tickets | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | state, need |
| t7-repairs | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | tenant, fit |
| t7-repairs | freehand | ✗ | ✓ | 0 | fail | n/a | n/a | n/a | 67% | 1 | state, share |
| t7-mealplan | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | lists, fit |
| t7-mealplan | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 80% | 1 | lists |
| t7-fasting | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 75% | 1 | fit |
| t7-fasting | freehand | ✗ | ✓ | 2 | fail | n/a | n/a | n/a | 100% | 1 |  |
| t7-focus | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-focus | freehand | ✓ | ✓ | 0 | pass | pass | n/a | pass | 100% | 2 |  |
| t7-carpool | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | lists, fit |
| t7-carpool | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | state, sched |
| t7-boxes | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-boxes | freehand | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-rsvp | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 80% | 1 | rsvp |
| t7-rsvp | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 50% | 3 | rsvp, diet, fit |
| t7-fuel | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 80% | 1 | fit |
| t7-fuel | freehand | ✗ | ✓ | 1 | fail | n/a | n/a | n/a | 83% | 1 | rule |
| t7-habits | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | fit |
| t7-habits | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 80% | 1 | notify |
| t7-caremom | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | lists, fit |
| t7-caremom | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 67% | 1 | lists, sched |
| t7-kanban | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | fit |
| t7-kanban | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 50% | 1 | state, rule, fit |
| t7-timesheet | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 75% | 1 | lists |
| t7-timesheet | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | rel, money |
| t7-rent | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | lists, fit |
| t7-rent | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 33% | 1 | lists, rel, money, sched |
| t7-flash | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 75% | 1 | lists |
| t7-flash | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | lists, rel |
| t7-vocab | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 83% | 1 | add |
| t7-vocab | freehand | ✗ | ✓ | 1 | pass | pass | pass | pass | 67% | 1 | word, add |
| t7-practice | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 83% | 1 | goal |
| t7-practice | freehand | ✓ | ✓ | 1 | pass | pass | pass | pass | 83% | 1 | minutes |
| t7-wardrobe | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | lists, fit |
| t7-wardrobe | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | lists, rel |
| t7-expenses | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | lists, fit |
| t7-expenses | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 17% | 1 | lists, state, money, share, rel |
| t7-poll | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | lists |
| t7-poll | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 33% | 3 | lists, rule, rel, fit |
| t7-baby | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 80% | 1 | fit |
| t7-baby | freehand | ✓ | ✓ | 0 | pass | pass | n/a | pass | 83% | 3 | share |
| t7-tickets-gig | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-tickets-gig | freehand | ✗ | ✓ | 1 | fail | n/a | n/a | n/a | 100% | 1 |  |
| t7-hikes | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t7-hikes | freehand | ✓ | ✓ | 0 | pass | pass | n/a | pass | 100% | 2 |  |
