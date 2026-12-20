# App maker scorecard: gpt-6-luna

2026-12-17 · max 1 model calls per prompt · judge gpt-6-luna (68 calls) · price unknown for gpt-6-luna: assumed $5/$30 per million tokens in/out; judge tokens 31244/8307 not included

**Highest tier passed:** guided 1, freehand 0, best of both 1 (most complex app passed: t6-bars, 3 checklist items). A prompt passes when check() is clean, it opens and its add / edit / run scripts do not fail, and at least 80% of its checklist is met. A tier passes at two thirds.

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

## Runs

| prompt | mode | pass | valid | lint | opens | add | edit | run | coverage | calls | unmet |
|---|---|---|---|---|---|---|---|---|---|---|---|
| t1-plants | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t1-plants | freehand | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t1-reading | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t1-reading | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 40% | 1 | rating, status, fit |
| t1-runs | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t1-runs | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | lists, dist, time, feel, total, fit |
| t1-birthdays | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 100% | 1 |  |
| t1-birthdays | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 25% | 1 | date, soon, fit |
| t1-packing | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | reset, fit |
| t1-packing | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | lists, done, reset, fit |
| t1-water | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | count |
| t1-water | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | count, goal, fit |
| t2-clients-jobs | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 20% | 1 | lists, rel, block, req |
| t2-clients-jobs | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | lists, rel, block, req, fit |
| t2-library | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 20% | 1 | lists, rel, uniq, isbn |
| t2-library | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | lists, rel, uniq, isbn, fit |
| t2-stock | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | sku, uniq, fit |
| t2-stock | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 17% | 1 | sku, uniq, low, qty, fit |
| t2-recipes | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 25% | 1 | lists, rel, cascade |
| t2-recipes | freehand | ✗ | ✓ | 0 | pass | pass | n/a | pass | 25% | 1 | rel, cascade, fit |
| t2-gradebook | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | lists, rel, range |
| t2-gradebook | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 20% | 1 | lists, rel, range, fit |
| t2-vehicles | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 20% | 1 | lists, rel, check, fit |
| t2-vehicles | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | lists, rel, check, cost, fit |
| t3-pipeline | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | states, need |
| t3-pipeline | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 33% | 1 | states, need, remind, fit |
| t3-meds | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 20% | 1 | notify, sched, taken, fit |
| t3-meds | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 20% | 1 | notify, sched, taken, fit |
| t3-bugs | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | states, closed, fit |
| t3-bugs | freehand | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | states, closed, fit |
| t3-orders | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | states, fit |
| t3-orders | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 40% | 1 | states, notify, fit |
| t3-invoices | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | states, sched, money, fit |
| t3-invoices | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 17% | 1 | states, sched, owed, money, fit |
| t3-weekly | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | sched, notify, fit |
| t3-weekly | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 20% | 1 | sched, notify, done, fit |
| t4-story | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | session, scenes, fit |
| t4-story | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 40% | 1 | session, scenes, fit |
| t4-grocery | guided | ✓ | ✓ | 0 | pass | pass | pass | pass | 80% | 1 | notify |
| t4-grocery | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | share, cam, screens, notify, fit |
| t4-caption | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 40% | 1 | session, phases, fit |
| t4-caption | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | session, phases, screens, score, fit |
| t4-split | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | money, fit |
| t4-split | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 40% | 1 | owes, money, fit |
| t4-trip | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | cal, map, fit |
| t4-trip | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | share, cal, map, screens, count, fit |
| t4-swaps | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 20% | 1 | lists, states, contacts, fit |
| t4-swaps | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 40% | 1 | lists, states, fit |
| t4-hunt-pair | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 50% | 1 | session, cam, fit |
| t4-hunt-pair | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | session, lock, cam, by, screens, fit |
| t4-mystery | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 60% | 1 | session, fit |
| t4-mystery | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 40% | 1 | session, keys, fit |
| t5-quest | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 43% | 1 | session, qr, lock, fit |
| t5-quest | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 43% | 1 | session, qr, lock, fit |
| t5-crm | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 38% | 1 | lists, rel, states, money, fit |
| t5-crm | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 25% | 1 | lists, rel, states, money, notify, fit |
| t5-chores | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 29% | 1 | lists, rotate, swap, rule, fit |
| t5-chores | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 29% | 1 | lists, rotate, swap, rule, fit |
| t5-wedding | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 29% | 1 | lists, rel, money, count, fit |
| t5-wedding | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 14% | 1 | lists, rel, money, notify, count, fit |
| t5-escape | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | session, fit |
| t5-escape | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | session, keys, share, reset, screens, fit |
| t5-shop | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 38% | 1 | lists, rel, states, money, fit |
| t5-shop | freehand | ✗ | ✓ | 0 | pass | pass | pass | fail | 13% | 1 | lists, rel, states, money, chart, notify, fit |
| t5-training | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 43% | 1 | session, keys, branch, fit |
| t5-training | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | session, keys, hist, branch, share, screens, fit |
| t5-league | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 67% | 1 | session, fit |
| t5-league | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | session, phases, score, hist, screens, fit |
| t6-lamp | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | scene, fit |
| t6-lamp | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | scene, shade, fit |
| t6-solar | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 25% | 1 | scene, tap, fit |
| t6-solar | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | scene, tap, sun, fit |
| t6-physics | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | game, gravity, end, fit |
| t6-physics | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | game, gravity, end, fit |
| t6-tilt | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | game, tilt, lose, fit |
| t6-tilt | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | game, tilt, lose, fit |
| t6-ar-sofa | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 25% | 1 | ar, perm, fit |
| t6-ar-sofa | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | ar, perm, size, fit |
| t6-ar-plant | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | ar, perm, conn, model, fit |
| t6-ar-plant | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | ar, perm, conn, model, fit |
| t6-bars | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 33% | 1 | plot, fit |
| t6-bars | freehand | ✓ | ✓ | 0 | pass | pass | n/a | n/a | 100% | 1 |  |
| t6-vr | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | scene, vr, fit |
| t6-vr | freehand | ✓ | ✓ | 0 | pass | n/a | n/a | pass | 100% | 1 |  |
| t6-thumbs | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 25% | 1 | thumb, scene, fit |
| t6-thumbs | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | thumb, scene, screens, fit |
| t6-hero | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 25% | 1 | hero, menu, fit |
| t6-hero | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | hero, menu, order, fit |
| t6-keys | guided | ✗ | ✓ | 0 | pass | pass | pass | pass | 0% | 1 | game, keys, land, fit |
| t6-keys | freehand | ✗ | ✗ | – | – | – | – | – | 0% | 1 | game, keys, land, fit |
