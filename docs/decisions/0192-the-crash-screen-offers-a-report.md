# ADR 0192: the crash screen offers a report

- Status: Proposed 2026-12-27 (needs the owner's word: the crash screen is in the frozen core)
- Date: 2026-12-27
- Related: ADR 0059 and ADR 0075 (the frozen core), ADR 0076 (the start screen under it)

## Context
Settings → Report a problem lets a person tell the makers what went wrong. A Settings page or an app that fails offers it as "Send this problem". The screen for everything else that fails, `ErrorBoundary` in `src/app/_layout.tsx`, has only Try again and Home. That is where a report would help most.

## Decision
Add one button to its row, after Home, and nothing else:

```tsx
<Btn label={w("Send this problem")} kind="ghost" onPress={() => router.replace("/settings/report")} />
```

It needs one import (`w` from `src/shell/strings/localize`), so two lines in all. The words exist in all languages. The error itself is already recorded there, so the report finds it.

## Why
This screen is drawn only in the core, so nothing outside can add a button to it.

## Alternatives considered
1. Leave it as it is: the report is still in Settings, Help and search, but a person has to know that.
2. Put the button in the start screen drawn below it (`bootstrap/`): those files are frozen and signed too, and it would show on every start.

## Consequences
- The report page is a normal route. If the failure is in the layout itself, it fails as well, and the person is back on this screen.
- No stored or exchanged format changes. Nothing is sent by the button.
