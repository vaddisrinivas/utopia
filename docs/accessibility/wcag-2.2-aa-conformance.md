# Utopia 2.7: WCAG 2.2 AA conformance report (draft)

Status: DRAFT from lane L46, 2026-12-15. Scope: the web build (`dist`, port 8146 of lane L46) at phone (390x844) and desktop (1440x900); native shells inherit the same renderer.
Method: automated (axe-core via `test/e2e/gate.spec.ts` and `scripts/a11y-system.mts`) plus code review of the renderer. Automated tools cover roughly a third of WCAG; criteria marked "manual" need a screen-reader pass (VoiceOver, TalkBack, NVDA) before this report is published.

## Evidence runs
- Gate (`npx playwright test --project=gate --workers=1`, desktop+phone): stopped at the 580 s limit after 12 of 142 tests (system screens). One failure: `system/chat@desktop` console `QuotaExceededError` (not an a11y defect). No axe serious/critical and no unnamed control in those 12 screens. Not a full run; rerun on a quiet machine (about 1 h at workers=1) before publishing.
- A1 re-run (2026-12-15, after fixes C1-C3): `os` suite green (My Day check fixed: habit emoji are now icon glyphs, the spec expected the emoji). Sweep light phone+desktop: 0 switch failures. Full gate (142 tests, workers=1): started 16:21, about 2 h; log `/private/tmp/claude-501/s/534098091267/scratchpad/a1-gate.log`; result to be appended here when it ends.
- Sweep (`scripts/a11y-system.mts`, light, phone+desktop, every system screen): 0 contrast failures; 51 distinct target-size failures, all `switch` controls 40x20 (rows in Publish, App settings, Settings > Apps) plus one unnamed switch on `settings-apps`.

## Criteria
| Criterion | Status | Evidence |
|---|---|---|
| 1.1.1 Non-text content | Partial | Gate: every control has a name on audited screens; unnamed controls on system/home, airport-checklist, aisle-map are lane R13's. The unnamed switch on `settings-apps` now takes its row label (A1). Alt text for user images: manual. |
| 1.2.x Time-based media | Manual | Replay.tsx only; no caption track support found in renderer (`<track>` absent). Apps that play media need captions supplied by the author. |
| 1.3.1 Info and relationships | Partial | Roles exist (button, switch, tab, status); heading/landmark structure in generated pages: manual. |
| 1.3.4 Orientation | Pass (review) | No orientation lock in the web build; rotate supported. |
| 1.3.5 Input purpose | Manual | autocomplete tokens on forms not audited. |
| 1.4.1 Use of colour | Manual | |
| 1.4.3 Contrast (minimum) | Pass (light) | axe `color-contrast`: 0 failures, all system screens, phone+desktop, light. Dark mode and looks (glass/bento/spatial): not run in this pass. |
| 1.4.4 Resize text | Pass (review) | `utopia:textScale` small..largest in `packages/theme/theme.ts`; browser zoom to 200% unverified. |
| 1.4.10 Reflow | Manual | Phone width 390 renders without horizontal scroll on audited screens (gate overflow flag); 320 px not run. |
| 1.4.11 Non-text contrast | Manual | |
| 1.4.12 Text spacing | Manual | |
| 1.4.13 Content on hover or focus | Manual | |
| 2.1.1 Keyboard | Partial | Gate taps every control; keyboard-only path through list rows exists (`basicCatalog.tsx` Tab handling). Full keyboard walk: manual. |
| 2.1.2 No keyboard trap | Manual | |
| 2.1.4 Character key shortcuts | Manual | `src/shell/keys.web.ts` shortcuts must be off or remappable: check. |
| 2.2.1 / 2.2.2 Timing, pause | Manual | Animated kit parts honour reduced motion (`packages/core/motion.ts`). |
| 2.3.1 Three flashes | Pass (review) | No flashing content in shell. Games: author responsibility. |
| 2.4.1 Bypass blocks | Pass (A1) | Skip-to-content link (`src/shell/skipLink.web.ts`): first Tab stop on web, moves focus into the `main` landmark; 44 px target, 15 languages. Verified in the browser. |
| 2.4.2 Page titled | Manual | |
| 2.4.3 Focus order | Manual | |
| 2.4.4 Link purpose | Manual | |
| 2.4.6 Headings and labels | Partial | Control names present; headings manual. |
| 2.4.7 Focus visible | Pass (A1, default look) | Theme focus ring (`theme.focus`, accent, 4 px, `installTV` in `src/shell/tvKeys.web.ts`) already applies to every web control after keyboard focus; verified on the skip link and a button (computed `outline: 4px solid` accent). Other looks: manual. C4 was a false finding. |
| 2.4.11 Focus not obscured (min) | Manual | Sticky bars vs focused rows: `onFocus` scrollIntoView present in the list field. |
| 2.5.1 Pointer gestures | Manual | |
| 2.5.2 Pointer cancellation | Pass (review) | Standard press handlers. |
| 2.5.3 Label in name | Manual | |
| 2.5.4 Motion actuation | Manual | |
| 2.5.7 Dragging movements | Manual | Reorder lists need a non-drag alternative: check. |
| 2.5.8 Target size (minimum 24) | Pass (A1) | Default minimum target is 44 (`pickTarget`). The web switch is now 48x24 with a hit slop (`SWITCH_MIN` in `basicCatalog.tsx`). Sweep (light, phone+desktop, every system screen): 0 switch failures; only a 43.9 px wide chip (`radio "All"` on Discover, above the 24 minimum). |
| 3.1.1 Language of page | Pass | `lang="en"` in `public/run.html`; app shell language: set from setLang (verify `<html lang>` updates). |
| 3.1.2 Language of parts | Manual | |
| 3.2.x Predictable | Manual | |
| 3.3.1 / 3.3.2 Errors, labels | Manual | |
| 3.3.7 Redundant entry | Manual | |
| 3.3.8 Accessible authentication (min) | Pass (review) | Lock is device auth, no cognitive test, no codes (solo-apps decision). |
| 4.1.2 Name, role, value | Partial | See 1.1.1. |
| 4.1.3 Status messages | Open | Surface role status/alert: lane R13. |

## Core defects for the orchestrator (core is frozen for L46)
- C1 (fixed in A1): Switch is 40x20 (WCAG 2.5.8 needs 24x24, project default is 44). Fix in the renderer Switch: pad the hit area to the `pickTarget` minimum. Affects 51 controls on 3 screens.
- C2 (fixed in A1): One switch with empty accessible name on `settings-apps` (renderer Switch must take its name from the row label).
- C3 (fixed in A1): No skip-to-content link (2.4.1).
- C4 (already present, `installTV` ring; verified in A1): No explicit focus-visible style (2.4.7); check per look.
- C5: `system/chat` console `QuotaExceededError` on load (not a11y; gate fails on console errors).

## Next steps before publishing
1. Full gate run (all screens, desktop+phone) and the sweep in dark mode and each look.
2. Screen-reader pass: VoiceOver (iOS, Mac), TalkBack, NVDA on the 10 core apps.
3. Fix C1-C4, then rerun and update the Status column.
