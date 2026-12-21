# Settings: groups, sections, search (U3, D5)

U3 grouped the sections under search; D5 put the groups first and the sections one level down (below).

The current map (nine groups, scopes, Add actions, one-box search) is in [docs/contributor/settings.md](../contributor/settings.md); the group list below is the D5 history.

## Shape

- Each section is still one file in `src/shell/settings/` exporting one component. Bodies were not rewritten.
- `src/shell/settings/catalog.ts` holds the **pure** data and helpers (no React, no components), so search and grouping are testable on their own:
  - `SECTION_META` — every section as `{ id, title, keywords, category }`, in landing order.
  - `CATEGORIES` — the five groups, each with the string key for its heading.
  - `norm` / `matches` / `search` / `byCategory` — fold case + accents, match all query terms (AND) against `title` + `keywords`, and split the list into category groups (empty groups dropped, order kept).
- `src/shell/settings/index.ts` pairs each `id` with its component (`COMPONENTS`) to build `SECTIONS: SectionEntry[]`, and re-exports the catalog helpers. It throws at load if an id has no component.
- `src/app/settings/index.tsx` is the landing: a `Field` search box over the grouped section rows. Blank query shows all groups; a query filters to matching sections and collapses to the groups that still have members; no match shows an `Empty` state (`settings.none`).

## Three levels (D5)

Settings opens as eight groups (level 1), a group opens its sections (level 2), a section opens its page (level 3; its "More" is the details). Never deeper. The groups are `CATEGORIES` in `catalog.ts`: icon, heading (`cat.*`) and a line of state (Look says "Dark · English"; the others name their first sections).

| Group | Sections |
| --- | --- |
| You & devices | You, Devices, Phone features |
| Look & language | Home screen, Appearance, Design, Language |
| Accessibility | Accessibility, Keyboard shortcuts |
| Privacy & security | Privacy, One app only |
| Sync & backup | Storage, Sync, Backup, Import, Your data |
| Apps | Apps, App sources, Show as one app, Modes, Quick actions |
| Assistant | AI, Connections |
| About & help | Help, Diagnostics |

- Routes: `/settings` (groups), `/settings/g/<group>` (sections), `/settings/<id>` (the page). The first two are the system app `sections` (`?group=`); search sits on both and jumps straight to any section, from any group.
- A window of 1000 or more shows the groups as a column on the left of every Settings page (`SettingsFrame`, like System Settings or the macOS sidebar); `/settings` then opens the first group on the right. A phone draws no column: its landing is the group list.
- `test/settings-tree.test.ts` holds the old flat list (`test/fixtures/settings-before.json`): every section stays reachable at depth 3, every word it matched still matches, every capability and action of its app is still declared.

## Search

`title` + `keywords` are English words (search is language-neutral); each section still renders its own translated heading. `keywords` carry synonyms a user might type — e.g. Appearance matches "theme", "dark", "colour"; One app only matches "kiosk", "lock", "pin". Query terms are AND-ed and accent/case-insensitive, so "idioma" finds Language and "cafe" would match "café".

## Adding a section

1. Add its file in `src/shell/settings/` (its own `<Section>` body).
2. Add a line to `SECTION_META` in `catalog.ts` (id, title, keywords, category).
3. Add the `id -> component` line to `COMPONENTS` in `index.ts`.

## Checks

- `test/settings-catalog.test.ts` — category assignment (every section in a known category, every category non-empty, unique ids) and search filtering (title + keyword hits, AND of terms, accent folding, no-match, group collapse).
- Headless Playwright (Chromium) at 390 and 1440 px, light + dark: landing, a filtered search ("kiosk" → Apps / One app only), and the no-match state. No page errors in any configuration.
