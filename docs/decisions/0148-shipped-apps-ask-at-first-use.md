# ADR 0148: an app that came with Utopia opens at once and asks at its first use

- Status: Rejected. Not accepted (the owner, 2026-12-23): the permission page stays before an app's first opening.
- Date: 2026-12-23
- Related: ADR 0029 (what an app asks for, in one place), ADR 0041 (one action engine), ADR 0077 (starters start empty)

## Context
A newcomer taps a card on Home and gets a permission page instead of the app. Nothing on that page is needed to look around, and there is no way yet to know why the app would want it.

## Decision
- An app opens without the page when it is the exact file that came with Utopia and asks only for features of this device. One that names a web address, a connection, another app's data, AI, workflows, a schedule or assistant notes still shows the page first. So does every app that did not come with Utopia, and a changed copy.
- The first time it needs such a feature, one question lists everything the page would list. Not now: nothing is used, what needed it stops with "needs your OK first", and the next use asks again. Allow: the same grant the page gives.
- Until that yes, the one check before every native call (`authorise`, `packages/runtime/perms.ts`) refuses, so a workflow, the assistant or a link can't use a feature nobody allowed either.
- `utopia:firstuse:<id>` on this device holds "ask" or "yes". It stays when the app is removed, so removing and undoing can't skip the question. Taking the permission back in Settings brings the page back for good. If the mark can't be stored, the page is shown.

## Why
The person is asked when the reason is on the screen. No feature is used earlier than before, and nothing leaves the device on opening.

## Alternatives considered
- Count opening as the yes: fewer steps, but the person never sees what the app may use.
- Ask per feature: closer to the phones' own way, but grants are one yes per app everywhere else.
- Also for apps with web addresses (Notes, Food): pictures from those addresses load without a native call, so opening alone could contact them.

## Consequences
- Of the six starters, Habits, Money, My Day and Business Card open at once; Notes and Food keep the page.
- Once opened, such an app counts as allowed for its Home widget, voice and actions on its own data, as it did after "Allow & open".
- On the web the question is the browser's own dialog; a browser may want a second tap for the camera or a file after it.
- Built and tried on a lane (`lane/HOMEPASS4`, `lane/FIRSTUSE`); not merged.
- New key on the device, never synced or in a backup. No exchanged format changes.
