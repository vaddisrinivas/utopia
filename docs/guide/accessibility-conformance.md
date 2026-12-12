---
title: Accessibility conformance (WCAG 2.2 AA)
summary: What Utopia meets, what it partly meets and what is untested, against WCAG 2.2 level AA. A working statement, not a certificate.
---

# Accessibility conformance (WCAG 2.2 AA)

**Status: partial conformance, self-assessed. Not yet signed off by the owner and not independently audited.** This is the honest state of Utopia's own screens and the built-in components apps are made from, as of the date of this file's last change. An app's own content can still fail where its author did not label things; `utopia-check` and the lint warn about the common cases.

How this was checked: automated axe-core runs over every screen in `npx tsx scripts/shell-check.mts` (part of `npm run e2e`); unit tests of the renderer (`test/accessibility.test.tsx`, `test/ime-forms.test.tsx`, `test/target-eink.test.tsx`, `test/layout.test.tsx`, `test/timegrid.test.tsx`); palette contrast tests (`test/style.test.ts`). **Not yet done:** manual passes with VoiceOver, TalkBack, NVDA, Switch Access/Switch Control and a braille display. Those rows say "untested".

| Criterion | Status | Evidence and gaps |
| --- | --- | --- |
| 1.1.1 Non-text content | Mostly met | Icons and images take `aria-label`; the lint flags unlabeled icon buttons. Decorative images are the author's call. |
| 1.3.1 Info and relationships | Met for fields | A required field carries `aria-required`; an invalid one `aria-invalid` and `aria-describedby` pointing at its error, which is an `alert`. Grouped fields (fieldset, radiogroup) are partial. |
| 1.3.2, 2.4.3 Order, focus order | Partly met | DOM order is reading order. Switch-access grouping is untested. |
| 1.3.4 Orientation | Met | Layouts adapt to the window; nothing locks orientation. |
| 1.4.1 Use of colour | Partly met | Status text carries words or an icon in the shell. The kit's `tone` colours on Text are the author's choice; a lint for tone-only status is not written. |
| 1.4.3, 1.4.11 Contrast | Met in the palettes | Text 4.5:1 and accents 3:1 in light and dark, tested; theme packs below 4.5:1 are refused; high contrast and e-ink raise it to 7:1 or more. App colours are nudged to 3:1 (`appColor`). |
| 1.4.4, 1.4.10 Resize, reflow | Partly met | Text scales to 150%; rows wrap. No large-text screenshot check for every starter app yet (U034). |
| 1.4.12 Text spacing | Untested | |
| 2.1.1, 2.1.2 Keyboard, no trap | Mostly met | Everything is reachable by Tab; Escape closes sheets; Cmd/Ctrl+K, comma and 1-9 are shell shortcuts. A TimeGrid block moves with Alt+arrows; Boards have move buttons. A keyboard-only end-to-end test per task is not written (U021). |
| 2.2.2 Pause, stop, hide | Met | Reduce motion (system or chosen) stops carousels and marquees; e-ink implies it. |
| 2.4.7 Focus visible | Partly met | The browser's focus ring is kept on web; custom focus styles are not tested on every component. |
| 2.4.11 Focus not obscured | Partly met | A focused field scrolls into view and the page adjusts for the soft keyboard (web `scrollIntoView`, iOS inset adjust). Android and web visual-viewport cases are untested on devices. |
| 2.5.1 Pointer gestures | Mostly met | Drag has a keyboard or screen-reader action (TimeGrid, Board). Long-press has right-click and Shift+F10. A lint for gesture-only controls is not written. |
| 2.5.3 Label in name | Met by construction | Visible label is the accessible name. |
| 2.5.7 Dragging movements | Mostly met | See 2.5.1. Sketch has no non-drag equivalent: drawing is inherently pointer-based. |
| 2.5.8 Target size (minimum) | Met | Buttons, checkboxes, chips and steppers are 44 points by default; the setting raises it to 48 or 56. |
| 3.2.x Predictable | Met | No change of context on focus or input; a field's action runs after the text settles. |
| 3.3.1, 3.3.3 Errors | Met | Errors show as text, are announced, and named. |
| 3.3.7 Redundant entry, 3.3.8 Accessible authentication | Met | Pasting works everywhere (several lines can be offered as rows); the lock uses device authentication, never a cognitive test. |
| 4.1.2 Name, role, value | Mostly met | Roles are set on the kit's controls; custom A2UI components rely on `@accessibility`. |
| 4.1.3 Status messages | Partly met | Errors are `alert`s; toasts and sync status announcements are untested with screen readers. |

Input methods: text fields do not submit or run keyboard shortcuts while an IME is composing (Telugu, Hindi, Japanese, Chinese, Korean), and an action tied to typing waits until the composed word settles. Mixed-direction text takes its own direction on the web (`dir="auto"`).

Known gaps, in order: screen reader and switch-access passes on real devices; keyboard-only end-to-end tests per primary task; a lint for colour-only status and gesture-only controls; large-text screenshots for all starter apps; foldable hinge layouts (the responsive hints react to window size, not to the hinge).

To report a problem, open an issue. Owner sign-off on this statement is pending.
