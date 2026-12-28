# Generators

Back to the [contributor guide](index.md). Scripts that write what would otherwise be typed by hand. Each states its usage, input and output in its header.

| Command | Does |
| --- | --- |
| `npm run gen:family -- --only=<id>` | Makes `apps/<id>.utopia.json` from `catalog/variants/<family>/<id>.json` and the family's template (`scripts/families.mts --generate`). |
| `npm run gen:words [-- --check] [-- --translate --model <deployment>] [-- --apply drafts.json]` | Edit `src/shell/strings/words/en.json` only. The script appends the missing words to the other language files (English copy, existing order and values untouched) and lists them in `src/shell/strings/untranslated-words.json` until someone translates them. `--check` writes nothing and exits 1 if a word is missing. `--translate` makes one batched call through `eval/provider.ts` (`EVAL_AZURE_BASE`, `EVAL_AZURE_API_KEY`; deployment from `--model` or `EVAL_AZURE_MODEL`); it is off by default and a missing or empty answer stays English. A system app or starter string must be translated by hand in te, hi, mr, kn, ta (test/untranslated.test.ts), not left as the English copy. `--apply` takes {lang: {English word: hand-written draft}}, replaces only values still equal to the English word (same placeholders required) and lists them in `src/shell/strings/machine-draft-words.json` until a native speaker signs off (delete the entry then). Words added in 2.8 (for example "### Attach", "⬇ Export Markdown") must be translated in every language file (test/words-no-english-copy.test.ts). |
| `npm run gen:sysapps [-- --check]` | Writes `src/shell/sys/apps.gen.ts`: one lazy loader per `apps/system/*.utopia.json` except Home, its layout and Navigation (`EAGER`). Run after adding a system app. |

Tests: `test/gen-scripts.test.ts` (temp dirs, no network).

Workspace delete/default-note words were added to en.json after R97 and carry the English copy until translated (FIXM2).
