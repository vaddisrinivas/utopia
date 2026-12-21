---
title: App file tools
summary: Check, reformat, rename and trace an app file from the command line, get completion in your editor, and turn a spreadsheet into an app.
---

# App file tools

All of these read the plain `.utopia.json` file and change nothing unless you say `--write`.

## utopia-check

```bash
npx utopia-check apps/water.utopia.json
npx utopia-check --strict apps/water.utopia.json
```

Errors mean install refuses the file; warnings mean it installs but looks wrong. `--strict` adds style rules some apps would fail: actions nested more than 5 deep, and a fixed label on a button repeated in every row of a list (a screen reader says "Delete" ten times; use `"Delete ${title}"`).

Warnings also cover: arithmetic on text (`add` of a text field counts it as 0), `sum` of a field the list does not have or that holds text or ids, an argument name a function does not take, a screen id that is a title or a position (`screen2`), and size limits (call chains longer than 5, a computed value reading more than 20 others, more than 300 components on a screen).

## Your own keys

A key Utopia does not know is flagged, because it is usually a typo. To keep your own data in the file, name the key `x-<you>-name` or with a reverse-DNS name like `com.example.name`. Utopia keeps those exactly as written through every tool (checker, rename, format, packs) and never uses such a name itself.

## Stable output

```bash
npx utopia-check --format apps/water.utopia.json            # shows what would change
npx utopia-check --format --write apps/water.utopia.json    # canonical key order
```

Canonical order is `name`, `description`, `messages`, `utopia`; `utopia` keys in the format's order, then your own keys A to Z; each component starts `id`, `component`. A generator that writes through it produces the same bytes every time.

## Renaming

```bash
npx utopia-check --rename action:saveJob=saveBooking apps/jobs.utopia.json
npx utopia-check --rename component:c_del=remove_client apps/jobs.utopia.json
npx utopia-check --rename field:clients.email=mail --write apps/jobs.utopia.json
```

Without `--write` it prints the changed lines. An action is renamed in `actions`, every button event, every `call` and every schedule. A component id is renamed in every screen that has it. A field (it must be declared in `lists`) is renamed in the list shape, the model, the starting data, `add` and `patch` ops, and the relative paths in the list's row template. It refuses a name that is missing or taken.

## Where does this come from

```bash
npx utopia-check --graph apps/jobs.utopia.json     # every edge: component reads data, button runs action, action writes data
npx utopia-check --why /total apps/jobs.utopia.json
```

`--why` lists what produces a value: the actions that write it, the computed value that sets it (and what that reads), and its starting data.

## In your editor

`packages/tools/bin/utopia-lsp.mts` is a language server (stdio) for `*.utopia.json`: completion and hover from the JSON Schema, the checker's errors and warnings on the thing they name, and go to definition from a button's event to its action and from a child id to its component. Point any editor with a generic LSP client at `npx tsx packages/tools/bin/utopia-lsp.mts --stdio`.

## Spreadsheet to app

```bash
npx tsx scripts/sheet-app.mts books.csv "My books"
```

The CSV's header and rows become a proposed app: a list with a field per column (number, date, yes/no, a choice for a few repeated words, long text; codes with leading zeros stay text), the rows as starting data, and a screen to browse and add. The proposal is a starting point: edit the file, or change the spec (`proposeApp` in `packages/import/propose.ts` returns it) and forge again.

## Importing: nothing is thrown away

An import from Todoist, Keep or a CSV with an `id` column keeps the source's own key as the item's id, so importing the same file twice finds the same items instead of adding them again.

- A value you already have is never overwritten. Fields the item lacked are filled in; where the file says something different, yours stays and the file's goes to the item's `$alt` (`{"title": "the file's version"}`), so both versions are kept.
- Every item keeps a `$raw` sidecar with what the app has no field for: the file's own record (Todoist's task, Keep's note, a Notion page's text), columns with no matching field, and a value as written before it became the field's type (`"1,200"` before `1200`, `"yes"` before `true`). Apps ignore `$raw` and `$alt`; backups and JSON export keep them.
- The import preview lists what the file cannot carry ("Not kept": projects, images, formatting), so you know what is only in `$raw`.
