# Settings: categories + search (U3)

Settings grew to ~18 sections stacked in one long scroll. U3 keeps every section's body as it was and changes only how they are listed: a search box at the top, and the sections grouped into five categories with a cleaner landing.

## Shape

- Each section is still one file in `src/shell/settings/` exporting one component. Bodies were not rewritten.
- `src/shell/settings/catalog.ts` holds the **pure** data and helpers (no React, no components), so search and grouping are testable on their own:
  - `SECTION_META` — every section as `{ id, title, keywords, category }`, in landing order.
  - `CATEGORIES` — the five groups, each with the string key for its heading.
  - `norm` / `matches` / `search` / `byCategory` — fold case + accents, match all query terms (AND) against `title` + `keywords`, and split the list into category groups (empty groups dropped, order kept).
- `src/shell/settings/index.ts` pairs each `id` with its component (`COMPONENTS`) to build `SECTIONS: SectionEntry[]`, and re-exports the catalog helpers. It throws at load if an id has no component.
- `src/app/settings/index.tsx` is the landing: a `Field` search box over the grouped section rows. Blank query shows all groups; a query filters to matching sections and collapses to the groups that still have members; no match shows an `Empty` state (`settings.none`).

## Categories

The landing is short rows (icon, title, one line of what's inside) under six headings; a row opens its section on its own page, `/settings/<id>` (`src/app/settings/[id].tsx`), with its Learn more link.

| Category (`cat.*`) | Sections |
| --- | --- |
| You | Home screen, Appearance, Accessibility, Language |
| Apps & AI | AI, Apps, App sources, One app only, Show as one app |
| This device | Phone features, Keyboard shortcuts |
| Data & storage | Storage, Data, Import, Backup |
| Connections & privacy | Connections, Privacy |
| Help & about | Help, Welcome, Diagnostics |

Phone features (`/settings/features`) is grouped too. Its first group, "Needs a real phone", checks NFC (read, and write a tag that opens this page), push from outside, place triggers, the home-screen widget and background runs, and each ✗ says what to change. Row labels are the device scripts' test ids (`test:<label>`): keep them.

## Search

`title` + `keywords` are English words (search is language-neutral); each section still renders its own translated heading. `keywords` carry synonyms a user might type — e.g. Appearance matches "theme", "dark", "colour"; One app only matches "kiosk", "lock", "pin". Query terms are AND-ed and accent/case-insensitive, so "idioma" finds Language and "cafe" would match "café".

## Adding a section

1. Add its file in `src/shell/settings/` (its own `<Section>` body).
2. Add a line to `SECTION_META` in `catalog.ts` (id, title, keywords, category).
3. Add the `id -> component` line to `COMPONENTS` in `index.ts`.

## Checks

- `test/settings-catalog.test.ts` — category assignment (every section in a known category, every category non-empty, unique ids) and search filtering (title + keyword hits, AND of terms, accent folding, no-match, group collapse).
- Headless Playwright (Chromium) at 390 and 1440 px, light + dark: landing, a filtered search ("kiosk" → Apps / One app only), and the no-match state. No page errors in any configuration.
