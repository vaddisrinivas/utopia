# Flagship research: Habits

Apps: `apps/habits.utopia.json` (daily habits: tick, streaks, days of the week, goals counted up with +1, skip and pause, note for the day, history heatmap and calendar, XP and levels), `apps/alcohol-free-days.utopia.json` (dry-day count since the last drink, quick check-in, weekly goal and drink limit, urge, mood and trigger, milestones, calendar and heatmap, daily check-in reminder).

Method: rivals chosen from the cited roundups or official pages (one link each); feature marks are coarse, limited to features widely listed for each rival. Marks: Has / Can (doable with today's blocks) / Needs. Apps checked in JSON.

Own-page check (A7d, Dec 2026): one page per rival from the rival itself. Six pages listed features; Fabulous's site and Loop's store page showed none we could read; TickTick and Reclaim were not re-checked. "Own" counts rivals whose own page shows the feature. Own pages add Habitica to custom frequency and Habitify to gamification.

## Rivals
| Rival | Platforms | Source | Own page checked |
|---|---|---|---|
| Streaks | iOS | https://zapier.com/blog/best-habit-tracker-app/ | https://streaks.app |
| Loop Habit Tracker | Android | https://zapier.com/blog/best-habit-tracker-app/ | Play Store page (no readable feature list) |
| Habitica | iOS, Android, web | https://clickup.com/blog/habitica-alternatives/ | https://apps.apple.com/us/app/habitica-gamified-taskmanager/id994882113 |
| Habitify | iOS, Android, Mac, web | https://toggl.com/blog/best-habit-tracker-apps | https://habitify.me |
| Productive | iOS, Android | https://clickup.com/blog/best-habit-tracker-app/ | https://apps.apple.com/us/app/productive-habit-tracker/id983826477 |
| Fabulous | iOS, Android | https://clickup.com/blog/best-habit-tracker-app/ | https://www.thefabulous.co (no feature list) |
| Way of Life | iOS, Android | https://clickup.com/blog/best-habit-tracker-app/ | https://wayoflifeapp.com |
| TickTick | iOS, Android, web, desktop | https://www.techradar.com/best/best-todo-list-apps | not re-checked |
| Strides | iOS, Android | https://www.stridesapp.com | https://www.stridesapp.com |
| Reclaim (habits) | web | https://reclaim.ai/blog/habit-tracker-apps | not re-checked |

## Features (3+ rivals)
| Feature | # | Own | Rivals | habits | alcohol-free | Block |
|---|---|---|---|---|---|---|
| Streak count | 9 | 5 | Streaks, Loop, Habitica, Habitify, Productive, Way of Life, TickTick, Strides, Fabulous | Has | Has (days since the last drink, best run) | |
| Daily check-in | 10 | 5 | all | Has | Has (Dry today / +1 drink) | |
| Custom frequency | 9 | 4 | Streaks, Loop, Habitica, Habitify, Productive, Way of Life, TickTick, Strides, Reclaim | Has (days of the week) | Has (dry days a week goal) | |
| Repeating reminders | 8 | 5 | Streaks, Habitify, Productive, Fabulous, TickTick, Strides, Habitica, Way of Life | Can (held back: see note) | Has (daily check-in, pause in settings) | |
| Stats/charts | 7 | 5 | Streaks, Loop, Habitify, Productive, Way of Life, TickTick, Strides | Has | Has | |
| Calendar history | 6 | 2 | Loop, Habitify, Way of Life, TickTick, Streaks, Strides | Has (heatmap, calendar, day log) | Has (heatmap, calendar) | |
| Sync across devices | 8 | 2 | Habitify, Habitica, TickTick, Productive, Fabulous, Strides, Reclaim, Streaks | Has (Utopia's encrypted device sync) | Has | |
| Measurable goals | 5 | 1 | Streaks, Loop, Habitify, Strides, TickTick | Has (goal and unit, +1) | Has (weekly drink limit) | |
| Notes on check-in | 4 | 4 | Way of Life, Habitify, Strides, Loop | Has (note for today goes into the log) | Has | |
| Health data link | 3 | 2 | Streaks, Habitify, Strides | Needs | Needs | Health data |
| Gamification/rewards | 4 | 3 | Habitica, Fabulous, Productive, Habitify | Has (XP, levels, confetti) | Has (milestones, confetti) | |
| Home widgets | 6 | 3 | Streaks, Loop, Habitify, Productive, Strides, TickTick | Has | Has | |
| Skip/pause day | 4 | 2 | Streaks, Loop, Way of Life, Habitify | Has (skip today, paused habit keeps its streak) | Has (day not tracked) | |

Note: Habits is a starter, and its tests pin it: four actions, the two sample habits, `/draft` and `/stats` (test/utopia.test.tsx), the list's CSV columns (test/csv.test.ts, test/lists.test.ts), and a sync snapshot that must not contain "notify" while an update swaps its permissions for share and camera (test/perms.test.ts, test/install.test.ts). So it has no reminders, every row change goes through one `check` action picked by `do`, and the new fields (days, goal, unit) are not CSV columns.

## Scores (13 common)
- habits: before Has 3/13 = 23%, reachable 10/13 = 77%. Now Has 11/13 = 85%; 11 of 12 doable (92%): reminders held back by the tests above.
- alcohol-free-days: before Has 4/13 = 31%, reachable 77%. Now Has 12/13 = 92%; 12/12 doable.
- Missing blocks: Health data.
