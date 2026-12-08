# Flagship research: Strength workouts

Apps: A = `gym-lift-log.utopia.json` (Lift Log: routines, programs, sets with a rest timer); B = `hiit-circuits.utopia.json` (HIIT Circuits: interval circuits with a phase timer, weighted moves logged per session).

Method (A7, checked 2026-12-07): each rival's own page (store listing or site; one per rival, listed below). Per feature, a page that says it counts 1, one that only implies it counts ½; a feature is common at 3 or more. Store listings leave out what every app does, so counts are a floor. Seven lifting apps and three interval timers, as A11 chose them.

## Top 10 rivals

| # | Rival | Platforms | Own page checked |
|---|---|---|---|
| 1 | Strong | iOS, Android | https://www.strong.app/ |
| 2 | Hevy | iOS, Android | https://www.hevyapp.com/ |
| 3 | JEFIT | iOS, Android, web | https://www.jefit.com/ |
| 4 | Fitbod | iOS, Android | https://apps.apple.com/app/id1041517543 |
| 5 | StrongLifts | iOS, Android | https://stronglifts.com/app/ |
| 6 | Boostcamp | iOS, Android, web | https://www.boostcamp.app/ |
| 7 | Alpha Progression | iOS, Android | https://alphaprogression.com/en |
| 8 | Intervals Pro | iOS, Apple Watch | https://intervalspro.com/ |
| 9 | Hiitmi HIIT Timer | Android (iOS listing checked) | https://apps.apple.com/ph/app/hiitmi/id6450996082 |
| 10 | Interval Timer (Float Tech) | iOS | https://apps.apple.com/us/app/hiit-timer-interval-timer/id1124297113 |

## Common features (score 3+)

Marks are after A7. Has = built and working; Needs = a new block.

| Feature | Score | Rivals (says; implies) | A | B | Block if Needs |
|---|---|---|---|---|---|
| Log sets, reps, weight by date | 4.5 | 2,4; 1,3,5,6,7 | Has | Has (weighted moves per session) | |
| Progress chart per exercise | 5 | 2,5,6; 1,3,7,9 | Has (weight and e1RM line) | Has | |
| Exercise library | 5.5 | 2,3,4,5,7; 6 | Has (24 seeded, by muscle) | Has (19 moves) | |
| Custom exercises | 4 | 1,2,5,7 | Has | Has | |
| Saved routines / circuits | 6 | 2,4,7,9; 3,5,8,10 | Has | Has (8 seeded circuits) | |
| Ready-made programs | 5 | 3,5,6,8; 2,9 | Has (4 seeded) | Has (3 seeded, day by day) | |
| Rest / interval timer (custom work, rest, rounds) | 9.5 | 2-10; 1 | Has (rest from a saved end; notify at the end) | Has (warm-up, work/rest × rounds, cool-down; notify per phase) | |
| Adaptive plans | 5 | 3,4,5,6,7 | Has (target steps up when all reps hit; AI coach) | Has (work +5 s at low RPE; AI idea) | |
| Workout history by date | 8.5 | 2,3,4,5,8,9,10; 1,6,7 | Has (calendar, heatmap) | Has | |
| Personal records | 7 | 1-7 | Has | Has | |
| Estimated 1RM | 6 | 1,2,3,5,6,7 | Has (Epley) | Has | |
| Warm-up sets | 7 | 1,2,3,5,6,7,10 | Has (ramp, logged apart) | Has (warm-up phase) | |
| Plate calculator | 3 | 5,6,7 | Has | Has (barbell complexes) | |
| Supersets | 5 | 1,2,3,6,7 | Has (paired exercises, rest after the pair) | Has (a circuit cycles its moves) | |
| RPE / RIR | 4 | 1,2,6,7 | Has | Has | |
| Body weight and measurements | 6 | 1,3,4,6,7,9 | Has (list + charts) | Has | |
| Muscle-group volume | 5 | 1,3,5,6,7 | Has (last 7 days) | Has | |
| Share a workout | 6 | 1,2,4,6,8,9 | Has (share sheet) | Has | |
| Follow friends / feed | (same pages as sharing) | 1,2,4,6 | Needs | Needs | Shared spaces |
| Voice cues | 3 | 8,9,10 | Has (rest over) | Has (each phase) | |
| Offline | 3 | 2,6,7 | Has (every app) | Has | |
| Sync / cloud backup | 8 | 1,3,5,7,8,9,10; 2,4 | Has (shell) | Has (shell) | |
| Apple Health / Google Fit | 6 | 1,4,5,7,8,9 | Needs | Needs | Health/wearable data |
| Watch app | 8 | 1,2,3,4,5,6,8,9 | Needs | Needs | Watch app |
| Lock-screen live timer | 3 | 5,6,7 | Needs | Needs | OS widgets / live activities |

Fixed from A11: "Interval templates" (1.5 on own pages) folds into the timer row; the timer works today in the foreground and alerts through `notify` with the app closed, so it moves from Needs to Has (a timer that keeps advancing phases in the background is still a Needs). Sync is a shell feature. Added from own pages: custom exercises, PRs, e1RM, warm-ups, plate calculator, supersets, RPE, body measurements, muscle volume, sharing, voice cues, offline, health sync, watch, lock-screen timers.

Below 3 on own pages, left out: reminders (5,10), notes per set (3; 2,7), CSV export (1,7).

## Coverage

| App | Before (A11 table) | Before (this table) | After (this table) | Buildable rows built |
|---|---|---|---|---|
| gym-lift-log | 30% | 5/25 = 20% | 21/25 = 84% | 21/21 = 100% |
| hiit-circuits | 10% | 4/25 = 16% | 21/25 = 84% | 21/21 = 100% |

Top missing blocks: health/wearable data, watch app, OS live timers, shared spaces, background phase timer.
