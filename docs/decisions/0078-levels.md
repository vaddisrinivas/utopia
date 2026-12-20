# ADR 0078: Levels — every UI piece and action comes at several heights, each a YAML shorthand for the one below

- Status: Accepted (owner, 2026-12-15: "div is raw, one level above is styled-div, another is add title, another level is page … could we do more like that")
- Date: 2026-12-15

## Decision

Authors pick their height and drop lower anywhere (a `long:` key on any node). Each level expands to the one below; only level 0 reaches the renderer, so the core does not grow.

**UI**
- 0 Primitive: Box, Text, Image, Icon, Input (the raw div).
- 1 Styled: Card, Chip, Button, Badge, Divider — tokens and variants, no raw values.
- 2 Piece: Section (title + body), Field (label + input + help + error), Stat, ListItem, EmptyState, Toolbar.
- 3 Block: Form, List (search, sort, group, swipe), Table, Board, Calendar, Chart panel, Detail, Gallery.
- 4 Page: ListPage, DetailPage, EditorPage (Notion-style), Dashboard, SettingsPage, Wizard.
- 5 App: the short form (ADR 0077).

**Actions**
- 0 Op: data.write, nav.go, net.fetch… (capabilities).
- 1 Step: set field, add row, remove row, open page, show toast.
- 2 Action: a named button = steps + confirm (when risky) + undo.
- 3 Flow: several actions + notify + log (e.g. "Settle account").
- 4 Automation: trigger (time, place, event) + flow, with budget and approval (ADR 0065).

## Why

Beginners and AI write at levels 4–5 in a few lines; experts drop to 0–2 only where they need to. One expander per level keeps the renderer thin and every app consistent with the Money/Food bar.

## Consequences

- Lane LV: level 1–4 UI and 1–4 action macros in packages/blocks (reuse shortForm/workspaceTemplate build()), a catalog page per level in docs/reference, the feature map lists levels, utopia-check names the level in errors.
- Existing apps keep working (they are level 0/1); a re-runnable pass may lift them later.

## Built (lane LV)

- `packages/blocks/levels.ts`: a node is `use: Name` among a screen's components (UI) or an action written as a Step list, Action, Flow or Automation; `expandOnce` goes one level down, `expandUI`/`expandActions`/`expandApp` all the way to catalog components and ops. `long:` on a node: a list replaces its expansion, a map is merged onto its first component. Errors are `level 4 (Page) ListPage "id": …` at the node's path, in utopia-check and the language server (through `fullApp`).
- `build()` in workspaceTemplate.ts is a Dashboard, a List and an EditorPage per list; the three short examples and every Workspace template expand to the same components as before (`test/golden/levels.json`, compared by id).
- An Automation's time trigger becomes `utopia.schedule`; every trigger also gives a workflow rule (`flowsOf`) with `max` as its budget and `from: "levels"` so it waits for the person's review (ADR 0065).
- `docs/reference/levels.md` is written by `scripts/levels.mts` (run at merge time by scripts/lane.sh).

Re-record note (GF5): when aliases become apps, the pin drops their `ws/` keys (811 to 740) with no hash changing; re-record with `tsx scripts/levels-golden.mts`.

FIXM10: the pin also holds `app/<id>` for every `specs/apps` spec (the built `apps/<id>.utopia.json`), so aliases folded into real apps stay covered and the floor of 100 holds.
