# ADR 0201: the known faults in the frozen core are put right in 2.8.10

- Status: Accepted (owner, 2026-12-27: "focus heavily on core changes, I dnot want future changes to it")
- Date: 2026-12-27
- Related: ADR 0059, ADR 0075 and ADR 0090 (the frozen core), ADR 0098 (where it lives), ADR 0192 (a report from the crash screen)

## Context
The review of all code left a short list of faults that live in the frozen files. The owner also said: "like in future there shouldnt be a need for release". A fault in the core can only be cured by a new installer, so the known ones are cured now.

## Decision
Faults only: no redesign, no new feature, no tidying. One commit each, with a test that fails before it.

| Fault | Where | Necessity |
| --- | --- | --- |
| A link in formatted text can pass itself off as another address (commit a6d2946c3, made before this record) | `packages/core/mdView.tsx` | security |
| A picture address that starts with a space, or with a slash and a backslash, gets past the check of declared hosts | `packages/core/kit.tsx` | security |
| Live play sends the device's own name, which often holds a person's name, to the other players | `src/app/play/[code].tsx`, `src/app/game/[id].tsx` | security |
| One screen that fails takes the whole app with it: the message sits under the phone's clock and stays after another link is followed | `src/app/_layout.tsx` | bug |
| Open over an embedded app does nothing on a phone, and cannot be seen | `packages/core/embed.tsx` | bug |
| A date inside an address or a number (`INV-2026-12-14`) is rewritten in words | `packages/core/when.ts` | bug |
| A list drawn without the long-list view stops at 500 rows and doesn't say so | `packages/core/Surface.tsx` | bug |
| The button an app puts in the top bar is cut at the top and bottom on an iPhone, and its label outgrows the bar with large text | `packages/core/chrome.tsx` | bug |
| An app's tabs, and the end of its page, lie under the phone's own bar | `packages/core/chrome.tsx`, `packages/core/AppView.tsx` | bug |
| A screen that came in by a link, and every pasted link on an iPad, goes blank at its next redraw | `packages/core/motion.ts` | bug |
| At the phone's larger text sizes labels lie over names on Home, and tiles and titles are cut | `packages/core/gridlayout.tsx`, `packages/core/mdView.tsx` | bug |
| With the keyboard open the first tap in a list that scrolls only closes the keyboard | `packages/core/ui.tsx` | bug |
| A chart of whole things has fractions on its axis | `packages/core/chartScale.ts` | bug |
| Home on a phone is drawn in an unfinished shape first and then jumps (commit 291c3df82) | `packages/core/gridlayout.tsx` | bug |
| A page on a phone has no ground of its own, so the one under it shows through while they move (commit 80f4e61e6) | `src/app/_layout.tsx` | bug |
| A tap on a reminder opens Home, or the app's first page, instead of the entry it is about | `src/app/app/[id]/index.tsx` | bug |

Added on 28 Dec 2026: faults cured under the same words of the owner that this table had not listed yet.

| Fault | Where | Necessity | Commit |
| --- | --- | --- | --- |
| A screen stays on its starting data when the app holds a key such as `@type` or data nested past 32 levels, and the first letter typed saves that over everything | `packages/a2ui/processor.ts` | bug | 6235378ee |
| Typing where the data holds a list instead of fields throws | `packages/a2ui/processor.ts` | bug | 38712d829 |
| A web page inside an embedded app or a widget reads and writes the data of the app around it, and runs its natives | `packages/core/embed.tsx` | security | b9255721c |
| Two apps that show each other run out of memory, and a widget that shows itself, or two of the next one, freezes Home | `packages/core/embed.tsx` | security, bug | 9b028eb41, d134c36c5, eab551b16 |
| An embedded app or widget writes numbers and dates in another language than the person's | `packages/core/embed.tsx` | bug | 74a5576d4 |
| A tap whose link or context can't be worked out does nothing and says nothing | `packages/core/AppView.tsx` | bug | dc83b3dbc |
| One part that can't draw its data takes the whole app down, on every opening | `packages/core/Surface.tsx` | bug | 14de533ac |
| After a delete, what was open in a row goes on to the next one: a dialog is one tap from deleting that too | `packages/core/Surface.tsx` | bug | 7174de440, ef5c69eef |
| A control's action is sent the value from before the control wrote it | `packages/core/Surface.tsx` | bug | 916626ead |
| A long table shows rows of the list before, so a tap opens another row than the one shown | `packages/core/bigList.tsx` | bug | d330ecea4 |
| A text pattern in an app can freeze the screen for minutes | `packages/a2ui/functions.ts`, `packages/a2ui/regexRun.ts` | security, bug | b413a601f, f95887484, 55ba9ada3, e2f0393e1 |
| On a TV the welcome holds the focus: the arrows and OK do nothing, and it comes back at every start | `packages/core/ui.tsx` | bug | 339822d66 |
| On a TV the arrows never reach an app's menu | `src/app/app/[id]/index.tsx` | bug | 601922851 |
| An app's tabs lose their icons in every language but English | `packages/core/chrome.tsx` | bug | a4a0383ec |
| A screen that has not named itself yet shows its route's name in the top bar (also ADR 0178) | `src/app/_layout.tsx` | bug | 2430bcdfa |

Tried and taken back: Utopia started again when the phone went light or dark (18eb2551b, taken back by f71879380), because a recording or a half-filled form could be lost. It follows now from outside the core (`src/shellui/useScheme.native.ts`): the next time Home is on screen, with nothing typed, running or held.

A screen that fails is now caught by `src/shellui/Caught.tsx`, outside the core. What it says and offers can change without touching the core again.

## Why
Each of these is decided in a frozen file; no app, theme or package can reach it.

## Alternatives considered
1. Leave them for a later release: the owner wants the core to stay as it is after this one.
2. Starter apps installed only after a tap, a report button on the last-resort crash screen, a signed start file: new behaviour or the owner's key, not faults in this sense. Left out. Which starter apps come is already data (`brand.json`).

## Consequences
- No stored or exchanged format changes.
- `core-allow.yaml` is not changed. The freeze check accepts these commits by this record and the `necessity:` line in each message.
