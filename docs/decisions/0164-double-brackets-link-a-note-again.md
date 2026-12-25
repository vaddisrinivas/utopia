# ADR 0164: `[[` links a note again

- Status: Proposed
- Date: 2026-12-23
- Related: ADR 0092

## Context
ADR 0092 moved Notes to BlockNote and dropped the `[[` page picker, with `@` in its place. The app never stopped telling people to use `[[`: the welcome note, the empty "Linked from" list, the guide and the editor's own description. Typing it did nothing.

## Decision
`[[` opens the same page picker as `@`, and a pick makes the same page mention. This replaces the words "`[[` page picker (now `@`)" in ADR 0092; the rest of that record stands.

## Why
A person who follows the app's own words gets what they say. It is one more trigger on the menu that is already there.

## Alternatives considered
- Rewording the note, the list, the guide and their 14 translations to `@`: more change, and it takes away the way in that other note apps share.

## Consequences
- Nothing stored changes: the link is saved as before.
- A `[[` typed as plain text opens the picker; Escape closes it and leaves the text.
