# ADR 0129: an embedded app is drawn only where this app may read it

- Status: Accepted by the front desk 2026-12-22, core access by the owner (entry COREFIX, 67949e189)
- Date: 2026-12-22
- Related: ADR 0060, ADR 0070, ADR 0073, ADR 0090 (core entries)

## Context
`Embed {app}` drew another app with all its data, whatever the embedding app had asked for or been allowed.

## Decision
It follows the one rule every cross-app read follows (`packages/sync/channel.ts`): the embedding app's `uses` or `reads`, the other app's `shares`, the person's yes, and no link switched off. No new permission.

- Only the lists it may read are given to the embedded runtime. Its other lists show what a fresh copy of that app shows.
- Without permission: one sentence, "{app} isn't allowed to show {other}", which opens the embedding app's settings. Nothing of the other app's data is read.
- A locked app shows "{name} is locked".
- Each app in a nest is asked for its own permission.
- A permission taken away, or a link switched off, clears an embed that is on screen.
- A custom widget that reads other apps (`app: "yours"` or `draft` with `sources`) is drawn by Utopia's own screens only; its grants are the person's, not the embedding app's.
- `Embed {app, widget}` is unchanged: the widget's owner marks it `shareable`.

## Why
The core draws `Embed` and builds the embedded runtime, so no outer layer can come between them. The rule and the change notice live outside (`packages/device/embedAccess.ts`).

## Alternatives considered
- A new "embed" permission: a second kind for the same read.
- Ask at the moment of drawing: a new question to design, and it would still have to be remembered.
- All data once any list is shared: more than was allowed.

## Consequences
- No stored or synced format changes.
- A preview (`AppPreview`) runs under `preview-<id>`, so a draft that claims an installed app's id gets none of its permissions.
- An app made or imported before 2.8.8 that embeds another without `uses`/`reads`, or embeds an app that shares nothing, now shows the sentence. No shipped app does this.
