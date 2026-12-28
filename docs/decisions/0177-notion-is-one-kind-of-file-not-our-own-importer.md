# ADR 0177: Notion is one kind of file, not an importer of our own

- Status: Accepted (on 2026-12-27 the owner asked for no Notion importer of our own and left the choices to us; no library fits, so the plain form below is the way)
- Date: 2026-12-27
- Related: ADR 0073 (decision 6, the converter, would be replaced), 0036 (capabilities)
- Labels: **run** = shown by a command; **read** = in source or documents; **guess** = neither

## Context

We hold a Notion API client, a converter both ways, a Settings screen and a second, separate file parser:

| Part | Lines (run: `wc -l`) | Used by |
| --- | --- | --- |
| `packages/blocks/notionApi.ts` | 358 | `notionBridge`, the Notion screen |
| `packages/blocks/convert.ts`, `noteNotion.ts` | 128 + 43 | the client and `notionBridge` only |
| `packages/import/notionBridge.ts` | 74 | the Notion screen |
| `src/shell/sys/notion.ts` | 114 | Settings, Notion |
| `apps/system/notion.utopia.json` | 635 | Settings, Notion |
| `packages/import/notion.ts` | 37 | Settings, Import |

The API path needs a token or the person's own OAuth client, and does not work in a browser (read: Notion sends no CORS headers). Notion itself exports a ZIP of Markdown and CSV files, and imports a ZIP of Markdown and CSV files, making pages and databases ([export](https://www.notion.com/help/export-your-content), [import](https://www.notion.com/help/import-data-into-notion); read).

Third-party options, looked at on 2026-12-27:

| Option | Licence, version | Downloads a week (npm) | Why not |
| --- | --- | --- | --- |
| `obsidianmd/obsidian-importer` (many sources) | MIT, release 2026-11-12, 1,982 stars | not on npm under that name | An Obsidian plugin, not a library (guess from the repo; code not read) |
| `@notesnook-importer/core` (many sources) | GPL-3.0-or-later, 2.6.1 | 662 | The licence does not fit ours |
| `notion2obsidian` | MIT, 2.6.1 | 41 | A command line for Bun; on a synthetic export it kept 1 of 3 Markdown files and left no output behind (run) |
| `notion-to-md`, `@tryfabric/martian`, `@notionhq/client` | ISC, ISC, MIT | 368k, 785k, 3.3M | Work against the API only, so they remove neither the token nor the browser limit |
| `mgks/NotesMigrator` | MIT, 50 stars | not a package | A web page, not a library |

None works in both a browser and React Native from a file and covers our targets. No bytes were measured: the web build failed in the work tree before it reached the bundle.

## Decision

Own no Notion code. Settings, Import and Export read and write one plain form, a ZIP of Markdown and CSV files, with libraries already shipped (`fflate` 0.8.4, `papaparse` 5.7.1, `yaml` 2.9.1). **No new dependency.**

- A source is one row of data: its name, the hint shown, which file is a page and which a database, which files to skip, the id to cut from names, and whether a ZIP may hold ZIPs. Notion is one such row. Obsidian and Bear exports are others.
- Export writes the same ZIP for any app. Notion's own Import reads it, so Export to Notion needs no code here.
- Live access to Notion stays possible only through the person's own MCP server in Connections (read in `packages/spec/src/format.ts`; not tried).
- A missing or unreadable file in the ZIP is named in the preview and nothing is written over. Apps imported before keep their data.

The order:

1. **This release only adds** the ZIP way in and out (`packages/import/zip.ts` and `sources.json` read it, `src/shell/sys/zipOut.ts` writes it). The Notion client, its token import and its export stay as they are.
2. A real Notion export is imported, and a ZIP of ours is imported by Notion, by hand. Neither has been done.
3. Only then is the Notion code removed.

Todoist, YNAB and Google Keep are rows of the same table, read by `rows.ts`. Apple Notes stays code: it has no columns or fields to map.

## The shape of a Notion export

| Point | Label |
| --- | --- |
| Pages are `.md`; a full-page database is a `.csv` with a `.md` for each subpage; subpages stand in folders; uploaded files are in the ZIP; Import takes a ZIP of `.md` and `.csv` | documented (help pages above) |
| Names end in a 32-digit id, and folders may lack one; large exports hold ZIPs named `…-Part-N.zip`; `__MACOSX` and dot files are noise | read in open parsers (`obsidian-importer`, `notion2obsidian`, AppFlowy) |
| `<name>_all.csv` is the whole table and `<name>.csv` a view of it, so `_all.csv` is read and the other left out. Our older parser, `notion.ts`, skips `_all.csv` instead | read in AppFlowy and its test |
| A record's page is `# Title`, then `Key: value` lines, then its text, in a folder named like the table | read in AppFlowy |
| A relation in a cell is `Name (path.md)`; a checkbox is Yes or No; how Notion's Import treats our record pages and `Tags:` line | inferred |

## Limits

A ZIP is refused with a message when it says it unpacks to more than 100 MB (the limit Anki decks have), holds more than 50,000 files, or nests ZIPs more than 3 deep. A file over 25 MB is not kept, as elsewhere. Paths in a ZIP are only names: nothing is written by them. The same file again adds nothing; a changed page comes in as a new one and never replaces. `fflate` does not check a file's checksum, so a damaged file that still unpacks is not noticed. In a browser, pictures are kept up to 2 MB for one import; the rest stay as names.

## Why

Notion already maintains both ends of the conversion. One plain form works in a browser, needs no secret and no network, and serves other sources with a new row, not new code.

## Alternatives considered

- **A third-party importer.** None fits (table above).
- **`@notionhq/client` in place of our client.** Keeps the token, the converter and the browser limit.
- **Notion code as an add-on loaded when used.** Keeps every line we would maintain. The owner dropped it.
- **Keep as is.** About 1,350 lines for one outside service.

## Consequences

About 720 lines of TypeScript and 635 of JSON can go (run: the table). New reader and writer code is perhaps 100 to 150 lines (guess).

People lose:

- Import by link, token or sign-in. They export from Notion first and pick the file.
- One-tap Export to Notion. They save a ZIP and upload it in Notion.
- Relations, rollups and formulas. A CSV import into Notion cannot create them (read), and coming in, a relation is text.
- Property types, options' colours, page icons and block formatting that Markdown and CSV do not carry. Types coming in are inferred from the values.

People gain import and export in the browser. Notes keeps its own pages and databases: `packages/blocks/notion*.ts` is mostly that document model, despite the name, and stays.
