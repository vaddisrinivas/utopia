// The six words added by the 2.8 lanes must carry a real translation in every language file, not the English copy gen:words adds.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const DIR = "src/shell/strings/words";
const NEW = [
  "### Attach", "### Page buttons",
  "Buttons you add to a database on this page show up here.",
  "⬇ Export Markdown",
  "📎 Attachments · ${length(value: ${/view/images})}",
  "↩ Linked from · ${length(value: ${/view/backlinks})}",
];

describe("2.8 words are translated, not English copies", () => {
  const langs = readdirSync(DIR).filter((f) => f.endsWith(".json") && !["en.json", "more.json"].includes(f));
  it.each(langs)("%s", (f) => {
    const w = JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as Record<string, string>;
    expect(NEW.filter((k) => w[k] === k)).toEqual([]);
  });
});
