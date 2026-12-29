// The six words added by the 2.8 lanes must carry a real translation in every language file, not the English copy gen:words adds.
import { describe, expect, it } from "vitest";
import { wordsOf } from "../scripts/gen-words.mjs";

const WORDS = wordsOf(); // as the app has them: a copy stands in as-written.json
const NEW = [
  "### Attach", "### Page buttons",
  "Buttons you add to a database on this page show up here.",
  "⬇ Export Markdown",
  "📎 Attachments · ${length(value: ${/view/images})}",
  "↩ Linked from · ${length(value: ${/view/backlinks})}",
];

describe("2.8 words are translated, not English copies", () => {
  it.each(Object.keys(WORDS))("%s", (l) => {
    expect(NEW.filter((k) => !WORDS[l][k] || WORDS[l][k] === k)).toEqual([]);
  });
});
