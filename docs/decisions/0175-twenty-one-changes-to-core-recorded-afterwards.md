# ADR 0175: twenty-one changes to core in 2.8.8, recorded afterwards

- Status: Accepted by the owner on 24 December 2026; number 21 was added after that
- Date: 2026-12-24
- Related: ADR 0059 (core freeze), 0090, 0098, 0129, 0172

## Context

This record is written AFTERWARDS. The first twenty commits below, in `5f092afb0..e538abc94`, and entry 21, made after that range, changed a core path without naming an Accepted ADR, and `scripts/core-guard.mts` fails on them. None of them was decided through this record before it was made.

"Needed core" is a judgement from reading the diff. Where it says an outside way existed, that way is an inference: nobody built or tried it. Tests and later proofs were found by reading test files, run logs and screenshots that are not in the repo; none was run for entries 1 to 20. Commit messages that say 'not compiled' or 'not run' describe only that moment.

## The commits

The hashes on `release/2.8.8`. Entries below use the numbers.

```text
 1  18af23ea8  fix(core): an own app whose id begins with sys- can't draw your widgets that read other apps (SYSOWN)
 2  3212cddb7  fix(lock): a locked app or entry left open is covered on coming back, with what was typed still there (APPLOCK)
 3  2d3ef4099  fix(links): https://<domain>/app/<id> opens the installed app, and installs nothing unasked
 4  a36d1aec8  fix(managed): alarms and notifications from before the managing began lose the workplace's entry titles too (OUTSIDE-OLD)
 5  2c8a6041c  The app's route: what its screen needs of the demo moves into the shell
 6  c9f033d69  427: an app built into Utopia takes an update that asks for more; what is new stays off until a yes (not compiled, not proven)
 7  c92597022  The held screen's icon is not cut off at the top of a window
 8  7aec0deb9  The held screen's text stays off the screen's edges
 9  18439d752  An erase does not wait for ever on one place, and the held screen stays clear of the status bar
10  87e61721d  A held device does nothing before storage and keys are open
11  928c577a5  fix(lock): the cover lies above open sheets and full-screen views too, with a way out (APPLOCK)
12  6ed515015  simplify(lock): the cover is drawn beside the lock screen, the app's route stays thin (APPLOCK)
13  fb3d92b9d  fix(reminders): a reminder follows its entry, in one place
14  c56761bf8  docs: regenerate package READMEs
15  35fabadce  docs: regenerate package READMEs
16  889fdeb50  chore: generated parts follow the merged state: the functions list, the workflow page, eight demo recordings, package readmes
17  32c578b44  refactor: make room in packages: build-only modules to scripts/lib, delete code nothing reaches
18  1b865a230  refactor: delete code nothing reaches (groupByApp, quatFromTo, pipelineExec, two unused types)
19  0b8e03efb  fix(checks): the shared log, date, JSON and storage helpers in this morning's changes
20  f69675d5d  chore(links): the link rule in one line, src within its budget
21  59ffe8f5b  fix(links): a link cannot climb out of /app/, and /share never fetches an app file from another site
```

## The twenty-one

### Needed core (3)

1. Commit 1
   - Change: the widget view (`packages/core/embed.tsx`) now asks the same permission rule as other widgets whether a screen may show your own widget that reads other apps, instead of trusting an id that starts with `sys-`.
   - Why core: the check that was wrong is in the widget view itself.
   - Test: `test/embed-permission.test.tsx`, "shows your own widget that reads other apps on system screens only, by id or as a draft".
   - Later proof: `test/embed-permission.test.tsx`, the case above (added by this commit). A later run with and without the fix (57 of 57 green with it, 7 red without; checked by hand, not in the repo): one of the 7 red is this case, but it failed there at the install refusal for `sys-` ids, so it does not by itself show red for the widget line. The owner approved this one line on 23 December.
2. Commit 2
   - Change: the app screen keeps a locked app mounted but hidden and draws a lock cover over it, so what was typed is still there after unlocking.
   - Why core: the app route decides what stays mounted and what is shown.
   - Test: `test/own-lock-cover.test.tsx`, "a locked app waits behind the lock screen, and what was typed is there again after a trip to the background" and "an unlocked entry left on screen is covered after the background, its neighbours are not".
   - Later proof: `test/own-lock-cover.test.tsx`, 3 of 4 red with the old route (that run covers numbers 2 and 12; checked by hand, not in the repo). The web pictures are of a later build and are not in the repo. Nothing seen on a device in that run.
3. Commit 3
   - Change: Android now claims `https://<domain>/app/` links, and a link to an app that is not installed opens Discover instead of the app route.
   - Why core: link filters are declared in `app.config.ts`, and the link redirect is a route file in `src/app/`.
   - Test: `test/well-known.test.ts`, "a link to an app opens it when it is here, and only shows it in Discover when it isn't: a link installs nothing". No test found for the Android filter line.
   - Later proof: `test/well-known.test.ts`, the case above; the commit says it was red before. Nothing found for the Android filter line; no device run of the link found.

### Did not need core (17)

4. Commit 4
   - Change: the start-up code calls `startNames()` on phones, so alarms and notices set before a device was managed keep only the app's name.
   - Outside core: it could have been started from a package start function the boot already calls, such as `startReminders`.
   - Test of the core line: none. `test/outside-names-old.test.ts` calls `startNames` itself. The commit says its tests were not run and the Kotlin was not compiled.
   - Later proof: `test/outside-names-old.test.ts` ran green only; no red run of it found. The Kotlin and iPhone module compiled later (checked by hand, not in the repo). The test calls `startNames` itself; nothing asserts the boot line. `test/start-random.test.tsx` only runs through the layout.
5. Commit 5
   - Change: two subscriptions moved from the app route into `useDemo` in `src/shell/demo.ts`, to get the route under its line limit.
   - Outside core: no behaviour needed it; it only trims a core file.
   - Test: `test/e2e/demotracks.spec.ts` checks 'Show me a demo' on `/app/<id>`; no run of it after this commit found.
   - Later proof: type check clean and 221 of 222 tests green on 7b1d96b69, which contains this commit (the red one was another ratchet; checked by hand, not in the repo). Those were not the browser test above.
6. Commit 6
   - Change: at start-up a built-in app's new permissions are held until a yes, and the app route draws the question (`AskFirst`).
   - Outside core: the hold could have run inside the starter loading in a package, and the question could have been drawn by the lock cover the route already draws.
   - Test of the core lines: none. `test/open-asks.test.tsx` calls `library.hold` itself and does not render the route. The commit says "not compiled, not proven".
   - Later proof: a script run over all built-in apps, 499 of 499 (checked by hand, not in the repo), but it calls `library.hold` itself, so it does not prove the boot line; only one web screen run of one app (Money, 2.8.7 to 722049ceb; checked by hand, not in the repo) goes through it. `test/open-asks.test.tsx` passed on daa0a0d29. Nothing proves the `AskFirst` route line. Phones are still open.
7. Commit 7
   - Change: the held screen's wrapper got padding on all sides, so its icon is not cut off.
   - Outside core: the spacing could have been set by the held screen itself.
   - Test: none.
   - Later proof: a screenshot of the Mac held screen (checked by hand, not in the repo): icon whole, with space above it, so it includes this commit.
8. Commit 8
   - Change: the held screen's wrapper got side padding, so its text stays off the edges.
   - Outside core: same as 7.
   - Test: none.
   - Later proof: a screenshot of the iOS held screen (checked by hand, not in the repo): text has side margins. Matched by date and picture.
9. Commit 9
   - Change in core: the held screen is wrapped in a safe-area view, so it stays clear of the status bar. The erase time limit in the same commit is outside core.
   - Outside core: the held screen itself could have kept clear of the status bar.
   - Test of the core change: none. The time limit is covered by `test/device-erase.test.ts`, "a place that never answers is named, and the places after it are still erased".
   - Later proof: the same iOS screenshot (checked by hand, not in the repo): held screen clear of the status bar. The time limit: `test/device-erase.test.ts`, the case above; and in the iOS simulator ('Still here: search' instead of hanging; checked by hand, not in the repo).
10. Commit 10
    - Change: the start-up screen tells `useHeld` when storage and keys are open, and a held device does nothing before that.
    - Outside core: `useHeld` could have waited by itself, if `openStorage` returned the same promise to a second caller (it does not today).
    - Test: `test/held-start.test.tsx`, "being erased on the web and the Mac: nothing is erased before the saved data and keys are open".
    - Later proof: the `test/held-start.test.tsx` case above (red without the line, per the commit); and a Mac run with the secrets empty after the erase (checked by hand, not in the repo).
11. Commit 11
    - Change: the app route passes the lock cover only while that app's screen is the focused one. The rest of the fix is outside core.
    - Outside core: the cover component could have asked for focus itself.
    - Test of the core line: none found.
    - Later proof: `test/own-lock-cover.test.tsx` red before, green after, and web pictures (checked by hand, not in the repo). Nothing asserts the focus condition alone.
12. Commit 12
    - Change: the cover drawing moved out of the app route into `LockCover` and `UnderLock` in the shell.
    - Outside core: it is a tidy-up that makes a core file smaller; no behaviour needed it.
    - Test: `test/own-lock-cover.test.tsx` renders the route, "a locked app waits behind the lock screen, and what was typed is there again after a trip to the background".
    - Later proof: `test/own-lock-cover.test.tsx`, 3 of 4 red with the old route (that run covers numbers 2 and 12); type check clean, 134 tests green on c9aa0041d (checked by hand, not in the repo).
13. Commit 13
    - Change: the start-up code calls `followEntries()`, so a reminder follows its entry.
    - Outside core: it could have been started from a package start function the boot already calls.
    - Test of the core line: none. `test/entry-reminders.test.ts` calls `followEntries` itself.
    - Later proof: `test/entry-reminders.test.ts`, and 98 of 98 reminder, part, preset and word tests (checked by hand, not in the repo). Nothing asserts the boot line.
14. Commit 14
    - Change: generated importer counts in `packages/core/README.md` and `packages/a2ui/README.md`.
    - Outside core: no code changed; the files only sit under core paths.
    - Test: none.
    - Later proof: no later proof.
15. Commit 15
    - Change: the same kind of generated README update as 14.
    - Outside core: no code changed.
    - Test: none.
    - Later proof: no later proof.
16. Commit 16
    - Change: the same two generated READMEs updated, among other generated files.
    - Outside core: no core code changed.
    - Test: none.
    - Later proof: no later proof.
17. Commit 17
    - Change: two unused types were deleted from `packages/a2ui/types.ts`.
    - Outside core: optional cleanup; nothing needed it.
    - Test: none (types only).
    - Later proof: type check only: clean on 926e63aa9, which contains this commit (checked by hand, not in the repo).
18. Commit 18
    - Change: the same two unused types deleted from `packages/a2ui/types.ts` as in 17.
    - Outside core: optional cleanup; nothing needed it.
    - Test: none (types only).
    - Later proof: type check only, as 17 (926e63aa9 contains this commit too).
19. Commit 19
    - Change: the start-up file and the link redirect import the key-value store through `@utopia/native/storage` instead of the Expo module.
    - Outside core: nothing behaves differently; it follows the shared-helper convention.
    - Test: none for the import change.
    - Later proof: `test/start-random.test.tsx` starts through `+native-intent` and the layout with `@utopia/native/storage` stood in (a load check, nothing more).
20. Commit 20
    - Change: the link redirect was rewritten on one line to fit the size budget, with the same rule.
    - Outside core: no behaviour needed it.
    - Test: `test/well-known.test.ts`, the case named in 3.
    - Later proof: `test/well-known.test.ts`, the case named in 3.

### Added after the owner accepted the record (1, needed core)

21. Commit 21
    - **Added after the owner accepted the record.** The acceptance was of numbers 1 to 20; this commit was made later the same day and was not in what they read.
    - Change in core: the link redirect (`src/app/+native-intent.tsx`) sends a link with a dot segment, a backslash form of one, or an encoded slash or backslash to Home, and reads the app id even when it is encoded or follows a doubled slash. The part of the commit in `src/shell/sys/share.ts` (`/share` reads an app file only from this device or this site) is outside core.
    - Why core: the link redirect is a route file in `src/app/`, and the rule that was too loose is in it.
    - Test: `test/link-escape.test.ts`, "refuses dot segments and encoded separators, and does not let an encoded id or a double slash install". The commit says it was red before; that red run was not repeated for this record.
    - Later proof: `test/link-escape.test.ts` and `test/well-known.test.ts` green on 2026-12-24 when this entry was written. No device run of such a link found.

## Decision

Keep the twenty-one changes as they are. This record, accepted by the owner, records them after the fact; it does not permit any later change to core.

## Why

The changes are already in the branch. Four needed core (1 to 3 and 21). Undoing or moving the other seventeen would be further changes to core.

## Alternatives considered

- Move the boot calls and the held and lock wiring out of core before release: more core edits and a new round of checks.
- Regenerate or revert the README and type changes: no effect on behaviour.

## Consequences

- Three of the twenty-one have no later proof (14-16, generated README text). Not asserted by any test or run found: the boot calls in 4 and 13, the `AskFirst` route line in 6, the focus condition in 11, the Android link filter in 3. Neither 3 nor 21 was seen on a device. The demo offer in 5 has a browser test with no run after the change. 7, 8 and the status-bar part of 9 rest on screenshots; 17 and 18 on the type check.
- Core has start-up calls and route lines that could live in packages; moving them is later work.
- `scripts/core-guard.mts` passes a commit that this record names by its hash, and no other: a commit that is rebased or picked again needs its new hash here.
