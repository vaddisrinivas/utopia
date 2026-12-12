---
title: Data model
summary: Link lists to each other, say what deleting does, keep codes exact, check fields together and run a process, all in the app file.
---

# Data model

An app can declare how its lists relate and what makes a record good, in `utopia.model`. Utopia enforces it when the app runs, and `utopia-check` reports a wrong declaration before the app is installed. Nothing here needs code.

```json
"lists": { "trips": { "name": "text", "code": "id", "start": "date", "end": "date", "status": "text" },
           "stops": { "place": "text", "trip": "id", "archived": "bool" } },
"model": {
  "trips": {
    "unique": [{ "fields": ["code"] }],
    "required": ["name", "start", "end"],
    "checks": [{ "fields": ["start", "end"], "message": "End must not be before start",
                 "rule": { "@call": "gt", "args": { "a": { "@call": "daysBetween", "args": { "from": { "@path": "/$row/start" }, "to": { "@path": "/$row/end" } } }, "b": -1 } } }],
    "states": { "field": "status", "start": "draft", "moves": { "draft": { "booked": ["start"] }, "booked": { "done": [], "draft": [] } } }
  },
  "stops": { "relations": { "trip": { "to": "trips", "kind": "one-to-many", "onDelete": "cascade" } } }
}
```

## Identifiers stay identifiers

Give a code, zip, account number, SKU or reference the field type `id`. It is text: `007` stays `007` in forms, CSV import and AI answers, and it is never summed. (A `number` that is written `007` is also kept as written rather than turned into 7.) `utopia-check` warns when a `number` field is named like a code.

## Relations

A relation says that a field holds the stable `id` of a row in another list. `kind` is how this list relates to `to`:

- `one-to-many`: many of these rows belong to one `to` row (a stop belongs to a trip). The field holds one id.
- `one-to-one`: at most one of these rows per `to` row. The field holds one id, and no two rows may share it.
- `many-to-many`: the field holds a list of ids.

Adding or changing a row with an id that no row has is refused, naming the field. Starting data is checked the same way.

## Delete rules

`onDelete` says what deleting a `to` row does to the rows that point at it. Deleting with `remove` follows it:

- `block` (the default): the delete fails and says what is in the way.
- `detach`: the field is cleared (the id leaves a many-to-many list) and the row stays.
- `archive`: the field is cleared and the row's bool field `archived` becomes true.
- `cascade`: the rows are deleted too, and so on down.

A many-to-many can only `block` or `detach`. To confirm a delete, ask `deleteImpact` what it would do and say it in your own words in a Modal:

```json
{ "@call": "deleteImpact", "args": { "of": "trips", "id": { "@path": "/ui/editing" } } }
```

It returns `blocked`, `detach`, `archive` and `cascade`, each a list of `{list, field, count}`, plus `canDelete` and `total`. Show the lines that apply ("Also deletes 3 stops"), and disable the button when `canDelete` is false.

## Unique fields

`unique` lists field sets no two rows may share. Values are compared after `normalize`: `trim`, `case`, `nfc` (the same letter composed or not) and `space` (runs of spaces are one); the default is trim, case and nfc. A row with an unanswered field in the set never collides. An `id` field is compared as written.

## Drafts and submitted records

Saving a row with `add` or `patch` only needs it to hold together: relations exist, unique fields are unique, the process is followed. That is a **draft**. Add `"submit": true` to the op that saves a finished record and the `required` fields and the `checks` must pass too. `utopia-check` warns when a list has `required` or `checks` and no action ever submits it.

## Checks across fields

A `check` has a `rule` (an expression that must be true, reading the record at `/$row/<field>`), a `message`, and the `fields` the error belongs to. A check does not run until all its fields are answered; `required` reports the missing ones.

To show errors on the inputs and block the button, use the functions: `fieldError` (one field, as an input check), `recordErrors` (all fields), `isValid` and `drafts` (the rows that would not be accepted as submitted).

```json
"checks": [{ "condition": { "@call": "fieldError", "args": { "of": "trips", "value": { "@path": "/draft" }, "field": "end" } }, "message": "Check the dates" }]
```

## Process states

`states` makes a field a process: `start` is where a new row begins, and `moves` lists, for each state, the states it may go to with the fields that must be answered to go there (`[]` for none). Any other change of that field is refused, and says where the row can go from where it is. `utopia-check` refuses a state no move can reach.

## Sets, bags and ordered lists

`kind` says how a list treats its rows: `ordered` (the default: the order people see is kept and `move` reorders it), `set` (adding a row that equals one already there changes nothing, so two copies merged never double it) or `bag` (repeats are fine and the order means nothing). Two devices adding at once always keep both rows of an ordered list or a bag; a set keeps one of two identical rows. `utopia-check` warns when an action `move`s a set or a bag.

```json
"model": { "tags": { "kind": "set" } }
```

## Checking input

Ready-made checks for an input's `@checks`, so an app configures them instead of writing a regex. An empty value passes: leave "is it there" to `required`.

| Function | Checks |
| --- | --- |
| `phoneCheck(value, country?)` | a real phone number |
| `moneyCheck(value, min?, max?)` | an amount like `12.50`, within a range |
| `dateRangeCheck(from, to, min?)` | the end is not before the start, and spans at least `min` days |
| `urlCheck(value)` | an http or https address |
| `idCheck(value, kind)` | a check digit: `luhn` (cards), `ean13`, `gs1`, `isbn10`, `isbn13`, `iban`, `uuid` |

## Missing values

A value can be **unset** (nothing there), **unknown**, **n/a**, empty (`""`), zero or false. Only the first three are "not answered", and they differ:

- Write unknown or n/a as `{"missing": "unknown"}` or `{"missing": "n/a"}`. Any field type takes them, and CSV and JSON export keep them.
- `sum`, `avg`, `min` and `max` skip what was not answered; they never count it as 0. `answered` counts the rows that were. `isSet` and `missing` (which says `"unset"`, `"unknown"`, `"n/a"` or `"answered"`) tell them apart.
- `required` and `isEmpty` treat unset, unknown and n/a as not answered; 0 and false are answers.
