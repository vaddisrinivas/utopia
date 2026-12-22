# packages/ui

Renderer pieces that live outside the frozen core (`packages/core`) so its core-fitness ceilings (`test/core-fitness.json`) only go down.

- `choicePicker.tsx`: the A2UI ChoicePicker (chips, radio, `displayStyle: "menu"` popup). `makeChoicePicker(deps)` takes the core's look (styles, colours, `Label`, `Errors`, `Lead`) as a lazy `deps()`; core calls it in `basicCatalog.tsx`. Behaviour unchanged from the INT285 code.
