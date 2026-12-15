# ADR 0051: Public docs site on a library (Starlight), not built yet

- Status: Proposed
- Date: 2026-12-14

## Context

The public Help is the web app's `/docs` screen (`src/app/docs`, `src/shell/docs/links.ts`, `src/shell/sys/docs.ts`) reading `src/shell/docs/content.gen.ts` (370 KB, bundled from `docs/guide` and `docs/reference` by `scripts/docs-ref.mts`). `scripts/pages.mjs` only writes one share-tag HTML file per page (about 12 lines). Question: can Starlight or VitePress build a site from the same markdown, with search, and delete custom code?

## Tried

Both on the 56 guide and reference pages, with the sources read in place (`docs/`, no copies). Scratch projects outside the repo.

| | Starlight 0.43 (Astro) | VitePress |
| --- | --- | --- |
| Install | 7 s, 390 packages, 384 MB | 7 s, 278 MB |
| Build | 2.6 s for 57 pages (incl. images to webp) | failed, see below |
| Output | 3.5 MB with search index | n/a |
| Search | Pagefind, built in | local search, built in |
| Config | 5 lines of Astro config plus 5 lines of content config (glob loader pointing at `docs/`) | about 3 lines |
| Mermaid | not needed by guide or reference (only `docs/index.md` uses it); plugin `astro-mermaid` | `vitepress-plugin-mermaid` |
| i18n | built in (locale folders) | built in |

VitePress failed twice: our front matter is not strict YAML (5 of 56 files have a `summary:` with a colon, so they need quoting, and three parsers here read it line by line), and it compiles prose as Vue, so a bare `<name>` outside code in `docs/guide/custom-builds.md` is a compile error. Starlight (plain Markdown) built after the same 5 front matter fixes, but every one of the 106 relative `.md` links stays `href="x.md"` and 404s until a remark plugin rewrites them (about 15 lines).

## Decision

Do not build it in this change. When we want a standalone site, use Starlight, and first quote the 5 front matter summaries (and make `docs-ref.mts` quote them) so the files are valid YAML.

## Why

The in-app Help must keep reading the same files offline, so `content.gen.ts`, `links.ts`, `sys/docs.ts` and `src/app/docs` stay. What a library replaces is only the `docs` block of `scripts/pages.mjs` (about 12 lines) and, for a public site, the web `/docs` screen's reach. Cost: about 10 config lines, a 15-line link plugin, a build step in `pages.yml`, and 390 extra dev packages (384 MB). That is net more code, not less, so it fails the least-code rule. `docs-ref.mts` stays either way: it generates from code.

## Alternatives considered

- VitePress: lighter install, but fails on our markdown until prose and front matter are changed.
- Keep the web `/docs` screen as the public site (now): no new dependency; search already exists in `links.ts` (`searchDocs`).

## Consequences

- No code change. Revisit if the docs need a standalone site, versioned docs or translations beyond the app's own; then the plan above takes about 30 lines and one `pages.yml` step (`npx astro build` into `dist/docs-site`, no new hosting).
