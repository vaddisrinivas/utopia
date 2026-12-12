# Accessibility statement (draft)

**Status: draft. The owner signs off before publication.** Based on the in-repo checks: [accessibility design](accessibility.md), the axe checks in `scripts/shell-check.mts`, and `test/accessibility.test.tsx`.

## Scope

The Utopia app on the web, iPhone, Android and the Mac. Apps made with Utopia are authored content: the app's author is responsible for its accessibility, and Utopia's kit components are built to support it.

## Target

WCAG 2.2 level AA, the goal. This statement does not claim conformance until the manual checks below are done.

## What is checked automatically

- axe checks on the shell (`scripts/shell-check.mts`).
- Unit tests for text scale, high contrast and reduced motion ([accessibility design](accessibility.md)).

## What still needs a person

- [ ] Screen reader pass on iPhone (VoiceOver) and Android (TalkBack), and on the web (one screen reader).
- [ ] Keyboard-only pass on the web: focus visible, no traps.
- [ ] Contrast of every text colour in the default and high-contrast themes (`scripts/contrast.mts`).
- [ ] Text scale at "largest" on each screen of the shell.

## Known gaps

To be filled in from the manual pass. Until then, none are listed as fixed.

## Feedback

Report an accessibility problem as a GitHub issue, or privately as described in [SECURITY.md](../../SECURITY.md) if it is a security matter.

## Sign-off

_Owner to write here: date, the checks done, and whether to publish._
