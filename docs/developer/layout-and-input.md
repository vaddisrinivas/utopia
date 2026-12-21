---
title: Layout and input hints
summary: Responsive Row hints, structured paste, and the IME rule, for app authors.
---

# Layout and input hints

- **Responsive rows.** A `Row` can carry `"stackBelow": "medium"` (stack its children in a column while the window is narrower than 600 points; `"expanded"`: narrower than 840) and `"columns": {"compact": 1, "medium": 2, "expanded": 3}` (children per line; a missing class uses the nearest smaller one). Window classes follow the window, so a split view, a fold or a rotated screen adapts too. A master-detail screen is a `Row` with `stackBelow` and two weighted children.
- **Structured paste.** A `TextField` with `"pasteTo": {"@path": "/paste"}` and `"onPaste": {event}` catches a paste of two or more lines (or a spreadsheet range) on the web, writes `{count, kind: "lines"|"table", rows}` to the path and runs the event; show "Add {count} items?" and map the table's columns with the import preview. One-line pastes go in the field as usual.
- **Clamped text.** `Text` with `maxLines` shows all of itself when tapped.
- **Typing and IMEs.** A `TextField` `action` runs after each change, but while an input method is composing it waits for the word to settle. Shell shortcuts and Escape ignore keys that belong to the IME.
- **Required and invalid fields** announce themselves: put a `required` check in `@checks` and the field is `aria-required`; when it fails it is `aria-invalid` and described by its error.

The sidebar rail clips its own overflow (`overflow: "hidden"` in `NavSlot`), so landscape phones (844x390) have one scroller, the page body, not a document scroll plus an inner one.

A `Column` (or any child of one) takes a numeric `padding` (space tokens, like `gap`): the app-frame error screens use it so their text never touches the screen edge.

`/requests` is a short alias of `/settings/requests` (the `ALIAS` map in `src/app/+not-found.tsx`); add a line there for another short link to a settings section.

Every one-line `<Pressable>` in `src` and `packages` carries a `role` and a label: `test/ratchets.json` (`pressableNoLabel`) only lets that count fall.
