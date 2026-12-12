---
title: Sessions, stories and quests
summary: Games, stories and hunts that you can leave and come back to. Every step is kept, a session replays the same from its seed, and a shared one merges between devices without losing a move.
---

# Sessions, stories and quests

A **session** is one run of something you do in turns: a story read aloud together, a clue hunt, a party game. Utopia keeps every step, so you can stop, come back tomorrow, look at any earlier step, or branch from it and try another way. Nothing needs the internet or AI.

## The apps

- **Branching Story**, **Who Took the Cake** (a mystery for a group) and **Training Scenarios** (a workplace exercise) are one app family. Choices set flags that change later scenes and choices. **Write or change the story** on the first screen opens the author mode: add scenes and choices, give a choice a flag, make a scene or choice need a flag.
- **Museum Hunt** and **Neighbourhood Walk** are cooperative quests. A clue is found by scanning its QR code, typing the code, or taking a photo. Some clues stay hidden until others are found. Progress, points and who found what are shared by everyone in the session. Write your own clues the same way you write a story.

Every session, and every step in it, can be exported as JSON lines from the app.

## Looking back, branching, nothing lost

- **History** lists every step. **View** shows the app as it was after that step and changes nothing. While looking back, choices are refused, so you cannot overwrite the past by accident.
- **Branch from this step** starts a new session that copies the steps up to there. The first session is left as it was.
- A step that does not fit (out of turn, twice in a phase, after the end) is not applied, but it is kept, and the session says how many there were.

## Pass and play

Put the names in the **Who is playing** box. The screen says whose turn it is. Pass the device. Pass and play on one device is not private: what one player chose is on the screen and in the history. For secret choices, play on separate devices.

## Shared sessions

A session is two lists in the app's data, `sessions` and `moves`, so sharing the app's data ([Sharing](sharing.md)) shares the session. Each step is its own row named by session, step and player, so two devices that each add a step offline both keep it. Members see the same state: it is worked out from the rows, in the same order everywhere, never stored.

What this does **not** give you, and what to expect:

- **Ordering is by step number, then player name, then id, not by the clock.** Two devices can each make step 5 offline. After they sync, the order is decided by that rule, so a step that looked like it was accepted on one device can turn out, after syncing, to have been played out of turn. It is not deleted: it moves to the "did not fit" count, and the history shows it.
- **Authority is trust.** Every editor of a shared app can add a step for any player name; Utopia does not check that the name is theirs. Viewers cannot add steps. Use it among people you trust, and keep a session between friends, not strangers.
- **It is not real-time.** Steps arrive when the devices sync. A fast game between several devices will show gaps and reorderings; turn-taking games and hunts, which wait for each other, are fine.
- **Two devices adding the same player's same step** make one row with two versions. That is a clash like any other, and it is kept as an open conflict, shown on the Conflicts screen once the no-data-loss work is merged, where you keep either or combine them.

## For app makers

An app declares a `session` block and keeps the two lists:

```json
"session": { "rounds": 1000, "players": {"min": 1, "max": 8}, "phases": [{"id": "choose", "turns": "each"}] }
```

- `phases` run in order, then the round repeats until `rounds` is reached. `turns` is `each` (every player once, in order), `all` (every player once, in any order, such as secret submissions that are revealed at the end) or `one` (one step by anyone).
- `sessionState(session, moves, upTo)` gives the state: round, phase, whose turn, who is still to move, the accepted and rejected steps, and `tags`, a count of accepted steps by their `type`.
- `sessionMove(state, by, type, data)` makes the row to add: `{"add": "/moves", "item": {"@call": "sessionMove", "args": {...}}}`.
- `sessionGate(list, field, state)` keeps the rows whose `field` is empty or names tags the session already has (`not: true` for the others): choices behind a key, clues behind a clue.
- `sessionBranch(state, to, upTo)` gives the rows for a branch. `sessionRoll(seed, label, sides)` and `sessionShuffle(seed, label, list)` give a die and a deal that come out the same on every replay of the same seed.

`utopia-check` refuses a `session` block with no phases, unknown `turns`, bad rounds or players, and an action that removes, resets or rewrites the `moves` list (a mistake is a new step). Replaying a session is the same fold from the same rows, so a bug report can hold a session's export and a seed instead of a screenshot.
