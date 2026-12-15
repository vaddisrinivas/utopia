# ADR 0060: Widgets: one small surface plus data sources, and Home as a page of blocks

- Status: Accepted (owner, 2026-12-14: "customizable home screen and most advanced homescreen with multiple widgets from apps ... apps can publish widgets in other apps or on home screen ... additive ... home screen is just a bunch of widgets. it can have templates ... then there is its own stuff too." and "think of notion like lifeos thing with widgets and other things ... clean look"; then "do all widgets now")
- Date: 2026-12-14

## Context

Home drew a fixed set of sections and two stat tiles per app (ADR 0036). The owner wants Home to be a page of widgets and blocks the person arranges, apps to publish widgets that other apps and the OS can show, and widgets the person (or the assistant) composes from several apps. Core changes here (`src/renderer`) are approved by the owner; ADR 0059 names this ADR for them.

## Decision

1. **A widget is a small A2UI subtree plus data sources.** `utopia.widgets[]` (app.file 2.1.0, extended, not bumped): `id`, `title`, `sizes` (s 1x1, m 2x1, l 2x2, xl 4x2), `components` (root id `root`), optional `actions` (names of the app's own actions), `refresh`, `shareable`, `sources` (`{app, paths[]}`, read-only). An app with none gets a default derived from its glance (`widget` lines, else its Stat tiles): zero work per app.
2. **`Widget` component** (`{"component":"Widget","app":"x","widget":"id","size":"m"}`) draws X's widget in an isolated runtime: its own processor and data, read-only (saves are dropped). The embedding app's data never enters it and none of X's data enters the embedder. Home (a system app) may show any widget; any other app only a widget marked `shareable`. A missing app shows an install hint. Taps run X's declared actions through the action engine (`capabilities.run`, caller kind `app`).
3. **Sources and grants.** A widget's own app is a source without a grant. Any other app is a cross-app source and reads nothing until the person grants that widget read access to that app (`grantRead`); grants are per (widget, app), revocable, listed in plain words ("Reads Money: balance, bills"), kept on the device in `utopia:widget-grants`. No grant, no data: the source simply resolves empty.
4. **Custom widgets** (built by hand, from the catalog, or by the assistant) are user documents: `utopia:widgets` (a list with ids and a `rev`; each save keeps the older copy under `utopia:widgets:history`, so nothing is lost). They are usable wherever a widget is. The assistant's output is validated (`checkWidget`) before it is shown: JSON, known components only, no scripts, sources only among those granted; a failure is shown in plain words and nothing is saved. It never runs code.
5. **Catalog widgets** are published like apps (`catalog/widgets/*.json`, same publish/verify path: a widget file is an app-file-shaped document that is checked by `checkWidget` before install).
6. **Home is a page of blocks**: `utopia:page` (list of blocks with ids; widget blocks and Home's own: heading, text, checklist, links, quote, divider, columns, linked list). Grid: 4 columns on a phone, 8 on a tablet, 12 on a desktop; sizes scale by the same factor (one layout model). Templates (Focus, Family, Fitness, Minimal, Classic) are JSON; applying one keeps the person's own blocks unless they choose replace, and replaced blocks stay in the page history.
7. **Looks** are token sets; `Home look` selects one (`classic`; `glass`, `bento`, `spatial` fall back to classic until designed).

## Consequences

- Core touched: `src/renderer/widget.tsx`, `src/renderer/blockpage.tsx`, `AppView.tsx` (registration).
- Cross-device sync of the page and custom widgets rides the existing snapshot work (not part of this change): until then they are per device.
