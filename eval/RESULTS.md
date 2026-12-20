# Eval results: every run, cost and experiment

Facts copied from lane reports (docs/roadmap/reports/*.md, git-ignored), eval/results/** (untracked) and `git log`. Blank = not stated. Prices are ASSUMED, not published (Haiku 5.5 real price unknown): rows say which. Totals are not comparable across rows.

## 1. Summary table

Judge = claude-haiku-5-5 unless noted. "pass" = valid + renders + add/edit/run ok + checklist >= 0.8 (judge `fit` scored only in single-shot runs, not agentic).

### 1a. First pass (single call or hidden repair), Haiku 5.5 unless noted
| run id | date | model | mode | set, n | pass | valid | $ total | $/app | s/app | calls (repair rounds) | price assumed | source | notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| EVAL2 guided | 2026-12-19 | Haiku 5.5 | guided, attempts 3 | t7, 50 | 21/50 (42%) | 100/100 (both modes) | 7.8 (gen 6.13 + judge ~1.3 + smoke ~0.3) | | p95 2.6 | up to 3 | $5/$30 | eval/results/claude-haiku-5-5-new50 | harness bug: 7 freehand "still loading" fails |
| EVAL2 freehand | 2026-12-19 | Haiku 5.5 | freehand, attempts 3 | t7, 50 | 16/50 (32%) | | (in row above) | | p50 2.1, p95 46.8 (run) | up to 3 | $5/$30 | same | the "old freehand" baseline |
| GEN1 freehand | 2026-12-19 | Haiku 5.5 | freehand | t7, first 30 | 14/30 (before 10/30) | | 6.18 main + 2.2 smoke = ~8.4 | | | | $5/$30 | eval/results/claude-haiku-5-5-gen1 (apps only) | stopped by cap; confounded by loadTypes fix |
| GEN2 smoke | 2026-12-19 | Haiku 5.5 | freehand + diagnose hints, attempts 3 | t7, 3 | 1/3 | 2/3 | 2.66 | 0.89 | 83 | 1.7 repairs | $5/$30 | GEN2 report | ~9x cost of old freehand ($0.10, 8 s) |
| GEN2 N=0 vs N=2 sweep | | | | | not run | | | | | | | | |
| EVAL5 freehand | 2026-12-19 | Sonnet 5.5 batch | freehand, 1 call | t7, 50 | 22/50 (44%) | 61/62 (t7+t8) | 0.99 (both modes, 124 requests) | | wall 156 s total | 1 | $2/$10 x0.5 batch, cache write 2x, read 0.1x | eval/results/claude-sonnet-5-5-batch/full | judge tokens not counted |
| EVAL5 guided | same | Sonnet 5.5 batch | guided, 1 call | t7, 50 | 23/50 (46%) | 62/62 | (in row above) | | | 1 | same | same | |
| EVAL5 t8 | same | Sonnet 5.5 batch | freehand / guided | t8 (heldout12), 12 | 7/12 / 6/12 | | | | | 1 | same | same | games 0/3 both modes |
| GEN3 A | 2026-12-19 | Haiku 5.5 | intent, 1 call | t7, 50 | 30/50 | 42 | | 0.040 | 2 | 1.00 (0) | $5/$30, judge excluded | eval/results/gen3-A7 | |
| GEN3 AR | same | Haiku 5.5 | intent + 2 repair rounds | t7, 50 | 36/50 | 46 | | 0.052 | 2 | 1.26 (0.26) | same | gen3-AR7 | shipped default (in-app) |
| GEN3 B | same | Haiku 5.5 | intent + nearest-app base + 2 rounds | t7, 50 | 39/50 | 49 | | 0.054 | 3 | 1.22 (0.22) | same | gen3-B7 | needs `catalog` |
| GEN3 B fix 1 | same | same | same, onDelete enum fixed | t7, 50 | 39/50 | 49 | | 0.051 | 3 | 1.16 | same | gen3-B7b | |
| GEN3 B fix 1-3 | same | same | rules-safe form defaults, no unique number | t7, 50 | 40/50 | 50 | | 0.052 | 3 | 1.16 | same | gen3-B7c | tuned on t7 failures: optimistic |
| GEN3 A t8 | same | Haiku 5.5 | intent | t8, 12 | 10 | 11 | | 0.037 | 2 | 1.0 | same | gen3-A8 | |
| GEN3 AR t8 run 1 / 2 | same | same | intent + repair | t8, 12 | 8 / 10 | 12 / 11 | | 0.047 / 0.044 | 2 | 1.25 / 1.17 | same | gen3-AR8a / AR8b | noise band: 2 apps |
| GEN3 B t8 | same | same | base + 2 rounds | t8, 12 | 9 | 12 | | 0.049 | 2 | 1.17 | same | gen3-B8 | |
| GEN3 B t8 fix 1 | same | same | same | t8, 12 | 9 | 12 | | 0.045 | 2 | 1.08 | same | gen3-B8b | untuned figure |
GEN3 generator spend total about 15.3 (judge excluded, $5/$30).

### 1b. Agentic (`claude -p`, tools Read/Write/Edit + `./validate`)
| run id | date | model | set, n | pass | valid | $ total | $/app | min/app | turns/app | price | source | notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AGE2 (capped 30 turns, conc 1) | 2026-12-19 | Haiku 5.5 | t7, 50 | 37/50 (74%) | 50/50 | 1.85 | 0.037 | 1.9 (wall mean 114 s) | 22.4 mean, 12 hit cap | claude-reported cost | eval/results/agentic-new50-haiku-5-5 | `fit` not scored; cap $15 |
| AGE3 (diagnose + recipes, conc 2) | 2026-12-19 | Haiku 5.5 | t7, 50 | 46/50 | | 1.61 | | | | claude-reported | agentic-new50-haiku-5-5-v2 | held-out 12: old 9/12, new 12/12; total spend ~2.6 (cap $12) |
| EVAL4 A (uncapped, stall kill) | 2026-12-19 | Haiku 5.5 | t7, 50 | 43/50 | | 2.39 (41 from claude, 9 stalled estimated from tokens) | 0.05 mean / 0.02 median | 1.70 mean | 19.68 mean, 52 max | claude-reported + estimate | agentic-new50-haiku-5-5-uncapped/SUMMARY.md | stops: pass 43, ended by itself 4, stalled 3, timeout 0; runner = AGE3 9da09a5ed |

### 1c. Multi-turn
| run id | date | model | set | result | $ total | price | source | notes |
|---|---|---|---|---|---|---|---|---|
| MT1 before | 2026-12-19 | Haiku 5.5 | fix, 3 apps | 0/3 fixed by turn 3, 2 regressions | 1.43 | $2/$10 | eval/results/multiturn-haiku-5-5 | old edit path |
| MT1 after (fix) | same | same | fix, 5 of 13 ran | fix rate by turn 1/2/3 = 1/5, 1/5, 1/5; 2 regressions | 2.01 | $2/$10 | same | 8 of 13 never ran (no start app or cap) |
| MT1 edit | same | same | edit, 7 of 10 ran | 5/7 pass at turn 1; 1 regression | 0.62 | $2/$10 | same | movies, subs = checker blind spot (fixed after run, not re-run) |
| MT1 start apps | same | same | tier 7 via AGE2 runner | 17 of 24 made; 4 passed at start | 4.92 | claude-reported | same | MT1 total ~8.98, over $8 cap |
| EVAL4 B (uncapped, <=20 user turns) | 2026-12-19 | Haiku 5.5 | fix: ran 7 of 13 (6 skipped, start passed); edit: ran 10 | fix 4/7 passed; edit 9/10 passed | 7.94 | $2/$10 | multiturn-haiku-5-5-uncapped/SUMMARY.md | fix turns mean 3.14, $0.74/app; edit turns 1.60, $0.28/app; total 28 min |

### 1d. Games (agentic, Haiku 5.5)
| run id | prompts | result | $ | source |
|---|---|---|---|---|
| GAME2 before | game-pairs, game-echo (t7) | 0/2 | | GAME2 report |
| GAME2 after | game-pairs, game-echo, h-guess, h-tictactoe | 3/4 (tictactoe fail: invalid JSON at pos 13189) | 0.57 | GAME2 report |
| GAME3 run 1 | h-connect3, h-tictactoe | connect3 pass (18 turns), tictactoe fail (41 turns, bot prompt wanted win-or-block) | 0.016 + 0.43 | GAME3 report |
| GAME3 run 2 | h-tictactoe, `bot:"greedy"` | pass (17 turns, 34 s) | | GAME3 report |

### 1e. Older evals
| run id | date | model | mode | set | result | $ | price | source |
|---|---|---|---|---|---|---|---|---|
| K03 luna | 2026-12-17 | gpt-6-luna (Azure), judge luna | guided / freehand, max 1 call | tiers 1-6, 45 | guided 5/45 (11%), freehand 3/45 (7%); highest tier guided 1, freehand 0 | not stated | $5/$30 assumed (real unknown), judge tokens excluded | eval/results/gpt-6-luna |
| EV1 rerun | 2026-12-17 | luna | freehand, attempts 1 | 21 prior failures | 0/21 -> 1/21 | est. 4.85 (over $4 cap) | $5/$30 | EV1 report |
| EV2 reference | 2026-12-17 | Haiku 5.5 | reference, A/B arms | 60-app set, 39 runs | 4/39 (10%), mean 48 | ~30.1 total with earlier runs | $5/$30 | docs/scorecards/claude-haiku-5-5.md |
| EV3 spec | 2026-12-17 | Haiku 5.5 | reference, spec-first | 60 apps x 2 arms | 66/120 (55%), mean 67, $0.09/run | est. 25.7 of $30 (all EV3 runs) | $5/$30 | eval/results/ev3-spec |
| EV3 nospec | same | Haiku 5.5 | `--no-spec` | 21 runs | 8/21 (38%), mean 66, $0.60/run | (in 25.7) | $5/$30 | ev3-nospec |
| EV3 sonnet | same | Sonnet 5.5 | arm A | 10 apps | 3/10, mean 65 | 2.07 | $5/$30 | ev3-sonnet |
| EV5 rescore | | none | rescore of EV3 kept apps | 115 scored runs | 66 -> 89 pass | 0 | | EV5 report |
| EV8 | | Haiku 5.5 | reference best-of-3, conc 6, arm A | 60 apps | 42/60 (70%), mean 71, 132 s wall | est. 8.25 (cap 20) | $5/$30 | eval/results/ev8 |

## 2. Experiments

Commits via `git log --grep`. All lanes tagged (ADR 0089) unless noted.

| lane | commit | question | change | result | decision |
|---|---|---|---|---|---|
| EV1 | 05ea6e717 (ADR 0082) | why 82 of 90 luna runs fail | error `near`, reasons prompt fix, talk follow-up | root cause: `--attempts 1` disables repair; rerun 0/21 -> 1/21 | kept; trap documented in docs/guide/ai.md |
| EV2 | 807b0a67e | can a model re-make real apps | reference mode, 60-app set | 10% pass | kept as harness |
| EV3/EV4 | 296f0e10b / ad4ad3c3d | does spec-first help | zod spec -> family generator, autofix, compact context | 10% -> 55%; no-spec 38%; Sonnet no better | kept; spec-first in shipped maker |
| EV5/EV7/EV8 | b1a97309b / 6a2ed6881 / b68b1d305 | best-of-N, scorer | best-of-3, tolerant scorer; temperature dropped (API rejects it for Haiku 5.5) | EV8 70% vs EV3 rescored 77% upper bound | kept; best-of-3 not shown better (no best-of-1 run) |
| EV6 | ac7789b80 | 3D/AR/game families | 3 families, 6 variants | 84 -> 90 variants; 6/9 EV3 fallbacks now compose | kept |
| EVAL2 | 952f6acbe | first pass on 50 new apps | tier7 set | guided 42%, freehand 32%; relations+rules 1/26; games 0/4 | baseline |
| EVAL3 | 96062945c | harness faults | `claudeBody` (effort only for models accepting it), `loadTypes()` in eval test, `EVAL_OUT` | judge no-answer cause inferred (haiku-4-5 rejects `output_config.effort`; live smoke not run); 7 freehand "opens" fails were harness | kept |
| GEN1 | 0580a6cdb | relations/rules/game examples | 2nd SYSTEM example, guide routing, `unmet()` repair | farm+genealogy 2 -> 5 of 8 on 30 prompts; games still 0/2 (cut-off JSON) | kept; cost regression: relation words route to full-file ($0.8/run vs $0.03) |
| GEN2 | 00d292f6a, 41e704cf9, 1f0853a84, bde6ee962 | full-app hidden repair loop with diagnose hints | rounds option, heldout12 as tier 8 | 16/50 -> 17/50 at 59 s/app; about $29 per 50 at assumed price (smoke: $0.89/app, 83 s, 3 prompts) | DROPPED as default; kept as fallback path. Retrieval, plan-first, compact output, N sweep not done |
| AGE2 | a786e07a3 | agent with `./validate` | `--tier 7` runner | 37/50; fails: rel 7 of 13, rule 3, state 2, lists 3, games 2/2 | baseline for agentic |
| AGE3 | 62b836862 | actionable diagnostics | `diagnose.ts`, recipes, play-id checker fix | 37 -> 46/50; held-out 9 -> 12/12 | kept. Checker bug: patch/remove used the first list id, false-failing multi-list apps (the "play-step bug"); fixed |
| EVAL4 | (no commit; eval patch in detached worktrees) | uncapped agentic and multi-turn | stall kill, <=20 user turns | 43/50; MT fix 4/7, edit 9/10 | measurement only |
| MT1 | 1c2489a2c | multi-turn fixes | self-check edit loop, `EDIT_RULES`, `modelGuide()` | only 5 of 13 fix apps ran; 1/5 fixed; edit 5/7 | kept; incomplete (see EVAL4 B for the later run) |
| EVAL5 | 9f9676565 | Sonnet batch first pass | `scripts/eval-batch.sh` | 22/50 freehand, 23/50 guided at ~$1 | kept as harness; forced tool_choice rejected by claude-sonnet-5-5 (auto used) |
| GAME2 | 4de623b0a | script-free games | `pairs`/`echo` presets | games 0/2 -> 3/4 | kept |
| GAME3 | 82eef44ca | tic-tac-toe style | `board` preset, `bot:"greedy"` | h-tictactoe fail -> pass | kept |
| GEN3 | 22ed272dd | deterministic first pass | intent schema + builder; A / AR / B | t7 16 -> 30 / 36 / 40 of 50; t8 within noise | kept (A+2 repair in app, B with catalog); old path stays as fallback |

Non-eval lanes in the same session (no eval spend): DIET2 91fcd76e5, BLAZE1 2cbe8494d, BLAZE2 36ac1edce, BLAZE3 aa8185c33, ASSIST2 10aa1981c. Not summarised here.

### Failure causes per set
- EVAL2 freehand t7 (34 fails): rel 17, lists 14, fit 9, money 8, state 6, rule 6, sched 4, share 2, game 2, block 2. Guided (29 fails): lists 21, fit 20.
- AGE2 t7 (13 fails): rel 7, rule 3, state 2, lists 3, game 2; farm-fields, gen-stories, game-pairs, game-echo, coffee, allowance, petvet, classes, volunteers, envelopes, mealplan, carpool, kanban.
- AGE3 t7 (4 fails): farm-fields, game-pairs, coffee, mealplan.
- EVAL5 Sonnet failed items: lists 35, fit 26, rel 16, money 8, rule 6, sched 5; play: run 5, edit 4, add 4.
- GEN3 AR t7 (14 fails): onDelete enum wrong (ours, fixed), scripted add vs rules (ours, fixed), envelopes (model, rollup rule), repairs/gen-people (screens: capability missing).
- GEN3 B final t7 (10 fails): gen-people, repairs (screens); gen-stories, poll (model); sleep, coffee, gen-people (add harness); boxes (search slot missing); vocab; tickets-gig (calendar); hikes (map).
- GEN3 t8: h-recipes, h-chores, h-bookclub (model); h-wedding (judge `fit`, cause not isolated); h-mole (no tap preset).
- MT1: game-pairs/game-echo (no card/board game block then; fixed later by GAME2), coffee (checker blind spot/persona), gen-stories (model chose script, no sandbox), movies/subs edits (checker blind spot, fixed after run).

## 3. Cost ledger (assumed prices, not comparable)
| experiment | $ | price basis |
|---|---|---|
| EV1 rerun | 4.85 est | $5/$30 |
| EV2 (with earlier) | ~30.1 | $5/$30 |
| EV3 | ~25.7 est | $5/$30 |
| EV8 | 8.25 est | $5/$30 |
| EVAL2 | ~7.8 | $5/$30 |
| GEN1 | ~8.4+ (judge excluded) | $5/$30 |
| GEN2 smoke | 2.66 | $5/$30 |
| GEN3 | ~15.3 (judge excluded) | $5/$30 |
| AGE2 | 1.85 | claude-reported |
| AGE3 | ~2.6 | claude-reported |
| EVAL4 A | 2.39 | claude-reported + estimate |
| EVAL4 B | 7.94 | $2/$10 |
| MT1 | ~8.98 | $2/$10 + claude-reported |
| EVAL5 | 0.99 | $2/$10 x0.5 batch |
| GAME2 | 0.57 | claude-reported |
| GAME3 | ~0.45 (0.016 + 0.43) | claude-reported |
| K03 luna | not stated | $5/$30 assumed |
| Sum of the stated rows | ~128.8 | mixed; arithmetic sum only |

- Whole 2.8 session: about $284.93 at last check before compaction (owner-facing orchestration, not eval). Weekly usage 49% at that time. Not re-measured.
- Rows may overlap (EVAL4 A reuses AGE3-style runs; MT1 start apps 4.92 is inside the MT1 total).

## 4. How to re-run
Credentials only via the agent-env wrapper, stderr to /dev/null; never print or pass keys in argv:
`/Users/<you>/.codex/skills/agent-env/scripts/run-with-agent-env.sh <cmd> 2>/dev/null` (path per global rules).
```bash
npm run eval:apps -- --dry-run                                            # mocked, no network
npm run eval:apps -- --model claude-haiku-5-5 --judge claude-haiku-5-5 --tier 7 --mode both --attempts 3 --price 5,30   # EVAL2 (~$7.8)
npm run eval:apps -- --model claude-haiku-5-5 --tier 8 --mode intent         # GEN3 (GEN3_B=1 for config B; tier 8 = heldout12)
npm run eval:apps -- --provider auto --model claude-haiku-5-5 --mode reference --best-of 3 --concurrency 6 --arms A --price 5,30   # EV8
npx tsx scripts/eval-agentic.mts --model claude-haiku-5-5 --tier 7           # AGE2; --prompts file.json for other sets (heldout12, game2, game3)
npm run eval:multiturn -- --model claude-haiku-5-5 --price 2,10 --cap 4 --rows <rows.json> --only <ids> --out eval/results/<dir>
scripts/eval-batch.sh <out> [ids] [modes]                                  # EVAL5 Sonnet batch, pueue group eval5
```
- Agentic: set `CLAUDE_CONFIG_DIR=<empty temp dir>`; child env is scrubbed to PATH, HOME, TMPDIR, CLAUDE_CONFIG_DIR, ANTHROPIC_API_KEY.
- Caps: `--cap <dollars>` stops between apps; eval:apps reference default 30. Always pass `--price`.
- Never `--attempts 1` for repair evals (disables repair rounds; EV1).
- Waiting hook blocks `sleep`/poll loops: `pq run '<cmd>'`, write `~/.cache/done/<id>` at the end, then one `pq wait <id>`; read the done-file.
- Output dir: `--out` or `EVAL_OUT` (absolute). Raw results are untracked; copy scorecards you need to keep.

## 5. Known gaps and unverified
- Noise: t8 (n=12) swings by 2 apps between identical runs (GEN3 AR 8 vs 10). Single run per prompt elsewhere; no noise band on t7.
- t7 is the tuning set for GEN3 fixes 2-3 (40/50 optimistic); t8 (heldout12) is the untuned figure (9-10/12). B8 not re-run with fixes 2-3.
- Judge `fit` item: scored in EVAL2/EVAL5/GEN3, not in agentic, so agentic % is easier; judge tokens not counted in most costs.
- Checker blind spots: scripted add into numeric-validated fields (fixed after MT1), multi-list play id (fixed AGE3), no-sandbox scripts, coffee persona.
- Capabilities missing: multi-screen, Map, Calendar, search intent slots; tap preset (whack-a-mole); `board` kind not mapped in intent (GEN3).
- Prices: Haiku 5.5 and Sonnet 5.5 real price unknown; rows use $5/$30 or $2/$10; luna price unknown.
- MT1: 8 of 13 fix apps and 3 edit apps never ran; typed-draft fix not re-run on a model.
- EVAL4 harness changes live in detached worktrees, not committed.
- GEN2 retrieval, plan-first, compact output, N sweep: not done. Guided mode not re-run after GEN1/GEN3.
- Best-of-1 vs best-of-3 same-scorer run: not run. Raw scorecard.json for EVAL2 lost with its worktree.
- CI never run on GitHub; live in-app runs of GEN3 not done.
