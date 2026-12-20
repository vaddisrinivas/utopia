# claude-haiku-5-5: reference eval (2026-12-17)

Mode `--mode reference` (eval/README.md): the model re-makes a real app from its description alone, with `.claude/skills/utopia-developer/SKILL.md` + `docs/reference/native.md` as system context (cached). Arm A: skill only. Arm B: skill + one similar app. Scored with no judge: `check()` clean, every screen renders, add/edit/run play, similarity to the real app >= 70 (`eval/reference/score.ts`). Up to 3 model calls per app. Cost is estimated at an assumed $5/$30 per million tokens (Haiku 5.5 price unknown), cache reads 0.1x. Guided mode is dropped from model evals.

## Main run (first 39 runs of the 60-app set, stopped at the $22 cap; 20 apps in A, 19 in B)
| arm | passed | mean score | calls/run | $ |
|---|---|---|---|---|
| A skill only | 1/20 (5%) | 53 | 1.75 | 9.15 |
| B skill + example | 3/19 (16%) | 43 | 1.84 | 13.03 |
| both | 4/39 (10%) | 48 | 1.8 | 22.17 |

Latency p50 44 s, p95 123 s. Tokens: 371k uncached in, 3.27M cache read, 0 cache write (the cache was warm from the earlier runs), 623k out.
Failure classes (35 fails): invalid-json 10, action-failed 9, low-similarity 5, does-not-render 4, wrong-component-kinds 3, missing-fields 2, missing-ops 2.
Worst 5: volunteer-hours B, seed-stash B, late-night-bites B, world-placements A, tip-the-maid A (all score 0, invalid-json after 3 calls).

## Two harness bugs found and fixed after the main run (not skill gaps)
- invalid-json (10/35): reply had text or a second object after the app; `extractJson` now takes the first balanced object (packages/ai/prompt.ts).
- does-not-render (4/35): "money is still loading: call loadTypes() first"; the eval did not call `loadTypes()` as the shell does.
- action-failed (9/35) is mixed: a missing `notify` permission (model), `script` needs a sandbox the eval host lacks (harness), an invalid time value, and 6 with no note (the action changed no data).

## Rerun after the fixes (4 apps that failed on those causes, both arms, $4.57)
Before 0/8 passed; after 2/8 (lawn-routes B 71, big-purchase A 78). No run failed on invalid-json or does-not-render any more. The rest failed on action-failed (3), missing-fields, low-similarity.

## Is the skill enough?
No skill edit made. No failure cause points to something SKILL.md lacks (it lists the permissions, ops and components, generated from packages/spec/language.yaml, and has two examples). B beats A by 3 vs 1 passes, too few to call B much better; the mean score is lower in B only because B had more invalid-json zeros (confounded). The 6 action-failed runs with no note (volunteer-hours A, foam-rolling A, late-night-bites A, earbud-takeaways A, kettlebell-flow A, lingolane-phrases A) are runs where the scripted add/edit/run action ran clean but changed no data. Checked on the real target apps of all six: the same scripted add, edit and run all pass, so the scorer's script matches the real app shape. That leaves the generated app (an action that needs a filled form or draft the script does not fill, or does nothing) but the generated files were not kept, so model fault vs script mismatch is unproven. Next run should pass `keep` to save them.

## Against the luna run (guided 11%, freehand 7%)
Not comparable: different model, different task (describe-then-score vs the 45 prompt checklist), different pass rule. Luna freehand 7% vs Haiku 5.5 reference 5% (A) / 16% (B) is a rough sign only.

Spend: about $30.1 in total with the earlier runs, slightly over the $30 cap (the cap applies per process; the rerun was allowed $4 after $26).

## EV3: make the model do better (2026-12-17)
Changes (all in the repo): spec-first (family spec held to a JSON Schema from a zod shape, expanded by `compose` in scripts/lib/familygen.mts; "none" or a failed spec falls back to full JSON), Claude schema as a forced tool, autofix before check (permissions, unknown keys, times; logged), repair feedback with allowed values and scripted add/edit/run notes, arm B gets 2-3 fragments of the similar app instead of the whole file, system context is a generated compact reference + 2 short apps instead of the 64 KB skill. Autofix, feedback, probe hook and the forced tool are in the app's own `generate()` too; spec-first is eval-only (it reads catalog/ from disk). Same 60-app set, `--keep`, attempts 3, prompt caching on, $5/$30 assumed (Haiku 5.5 and Sonnet 5.5 prices unknown). Estimated total spend about $25.7 of the $30 cap (caps 12 + 12 + 6, enforced in-process between runs).

| run | arm | runs | passed | mean score | calls/run | via spec | autofixed | $ | failure classes |
|---|---|---|---|---|---|---|---|---|---|
| spec | A | 60 | 32 (53%) | 66 | 0.28 | 51 | 0 | 5.72 | missing-fields 17, wrong-component-kinds 5, invalid-json 2, action-failed 2, check-failed 1, missing-ops 1 |
| spec | B | 60 | 34 (57%) | 68 | 0.28 | 51 | 1 | 5.28 | missing-fields 16, wrong-component-kinds 6, missing-ops 1, invalid-json 1, check-failed 1, action-failed 1 |
| spec | A+B | 120 | 66 (55%) | 67 | 0.28 | 102 | 1 | 11.00 | missing-fields 33, wrong-component-kinds 11, invalid-json 3, action-failed 3, missing-ops 2, check-failed 2 |
| nospec | A | 11 | 3 (27%) | 60 | 1.82 | 0 | 1 | 5.44 | missing-fields 5, wrong-component-kinds 1, invalid-json 1, action-failed 1 |
| nospec | B | 10 | 5 (50%) | 74 | 2.30 | 0 | 0 | 7.11 | action-failed 2, missing-fields 2, wrong-component-kinds 1 |
| nospec | A+B | 21 | 8 (38%) | 66 | 2.05 | 0 | 1 | 12.55 | missing-fields 7, action-failed 3, wrong-component-kinds 2, invalid-json 1 |
| sonnet | A | 10 | 3 (30%) | 65 | 1.30 | 0 | 1 | 2.07 | missing-fields 3, missing-ops 2, low-similarity 2 |
| sonnet | A+B | 10 | 3 (30%) | 65 | 1.30 | 0 | 1 | 2.07 | missing-fields 3, missing-ops 2, low-similarity 2 |

- "spec" = full EV3 (spec-first on, then full JSON for what it does not cover). 102 of 120 runs (51 of 60 apps) went through the family generator; 9 apps per arm fell back to full JSON (family "none" or a spec that failed check). "calls/run" counts only the full-JSON calls; the one spec call per app (about $0.03) is booked to the first arm, so arm B repeats arm A's spec result when the spec path was used: the arms differ only on the 9 fallback apps.
- "nospec" = `--no-spec`: compact context, fragments, autofix, feedback, full JSON only. Stopped at the $12 cap after 21 runs (11 apps), so its sample is small; its pass rate has a wide noise band.
- EV2 (above, skill only, whole example): A 1/20 (5%), B 3/19 (16%), both 4/39 (10%), mean score 48, $22.2 for 39 runs. Not the same runs as nospec (EV2 stopped at 39 runs; nospec at 21, the same first apps of the set).
- Before/after, pass: EV2 10% -> nospec 38% -> spec 55% (both arms). Mean score 48 -> 66 -> 67. Cost per run: EV2 $0.57 -> nospec $0.60 -> spec $0.09. Failure classes moved from invalid-json 10 and action-failed 9 (of 35) to missing-fields as the top class (spec 33 of 54 fails, nospec 7 of 13); invalid-json 3 of 120 and does-not-render 0 in spec.
- Caveats: the pass rule (similarity >= 70 to the real app, no judge) rewards list-shaped apps, which the family generator makes well; 55% is not evidence it re-makes apps as a person would. Fallback apps (the 9 per arm) are the full-JSON test: see nospec for how that path does alone. Autofix fired in only 3 of 151 runs, so most of the gain is spec-first and the smaller context, not autofix. Fragments (B) vs whole example: nospec B 5/10 vs A 3/11, too few to call.
- Ceiling: claude-sonnet-5-5, 10 apps, arm A, full EV3 path (spec on): 3/10 passed (30%), mean score 65, $2.07; spec was not used for these 10 (family "none" or fallback: viaSpec 0), so this measures Sonnet on the full-JSON path; compare nospec A (Haiku) 3/11 (27%), mean 60. Sonnet is no better on this sample.
- Ship in 2.8? Spec-first is eval-only; what the app gets (autofix, feedback, forced tool) is unmeasured on its own. Decision is the owner's.

## EV8: best-of-3, tolerant scorer, families (2026-12-17)
Same 60 apps, arm A only (compact context as shipped), `--best-of 3 --concurrency 6 --keep`, attempts 3, caching on, $5/$30 assumed. Claude's API rejects `temperature` for Haiku 5.5 ("deprecated for this model", smoke call), so the Claude adapter sends none and candidates differ by their hints only (test in test/ai.test.ts).

| run | scorer | passed | mean | $ | $/run | wall |
|---|---|---|---|---|---|---|
| EV3 arm A (raw) | old | 32/60 (53%) | 66 | 5.72 | 0.095 | about 35 min with 6 sequential-per-process runs |
| EV3 arm A, kept apps re-scored | new (EV5) | 44/57 (77%, upper bound: valid + renders + new similarity, play status not stored) | 73 | | | |
| EV8 best-of-3 | new | 42/60 (70%) | 71 | 8.25 | 0.137 | 132 s |

- Failure classes EV8 (18): wrong-component-kinds 8, missing-fields 7, missing-ops 2, action-failed 1. No invalid-json, does-not-render or check-failed. 53 of 60 apps went through spec-first; 7 fell back to full JSON.
- The fair comparison is EV3 re-scored (77% upper bound, 57 apps kept) vs EV8 (70%, play included): best-of-3 did not beat the re-scored single candidate here; a like-for-like best-of-1 vs best-of-3 was not run (about $8 more, outside the $20 brief).
- Candidate 2/3 win rate: not recorded in rows (rows keep only the winner); unknown.
- 3D/AR/game apps: the 60-app set has none (no Scene3D, ARScene or Plot3D in any target); the 2 game-named apps are list apps (game-wishlist 76, game-completion 75, both pass). EV6's scene/ar/game families are untested by this set.
- Wall time 132 s for 60 runs at concurrency 6, about $0.14/run.
