import { lines, tool, type Tool } from "./kit";

// Reference group: copy this shape. One tool = id, name, summary, inputs, run, tests.
const T = (id: string, name: string, summary: string, run: (s: string) => string, tests: [string, string][]): Tool =>
  tool({ id, name, summary, group: "text", in: [{ name: "text", kind: "long" }], run: (i) => run(String(i.text ?? "")), tests: tests.map(([a, b]) => [{ text: a }, b]) });

export const tools: Tool[] = [
  T("text.uppercase", "Uppercase", "Make all letters capitals.", (s) => s.toUpperCase(), [["Hello", "HELLO"]]),
  T("text.lowercase", "Lowercase", "Make all letters small.", (s) => s.toLowerCase(), [["Hello", "hello"]]),
  T("text.reverse-lines", "Reverse Lines", "Last line first.", (s) => lines(s).reverse().join("\n"), [["a\nb\nc", "c\nb\na"]]),
  T("text.sort-lines", "Sort Lines", "Sort lines A→Z (natural order).", (s) => lines(s).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join("\n"), [["b2\na\nb10", "a\nb2\nb10"]]),
  T("text.dedupe-lines", "Remove Duplicate Lines", "Keep the first of each repeated line.", (s) => [...new Set(lines(s))].join("\n"), [["a\nb\na", "a\nb"]]),
  tool({
    id: "text.replace", name: "Find & Replace", summary: "Replace text, optionally with a regular expression.", group: "text",
    in: [{ name: "text", kind: "long" }, { name: "find" }, { name: "with", label: "Replace with" }, { name: "regex", kind: "bool", label: "Regular expression" }],
    run: (i) => String(i.text ?? "").replaceAll(i.regex ? new RegExp(i.find, "g") : String(i.find ?? ""), String(i.with ?? "")),
    tests: [[{ text: "a-b-c", find: "-", with: "+" }, "a+b+c"], [{ text: "a1b22", find: "\\d+", with: "#", regex: true }, "a#b#"]],
  }),
  tool({
    id: "text.count", name: "Word Count", summary: "Characters, words, lines and reading time.", group: "text", in: [{ name: "text", kind: "long" }],
    run: (i) => { const s = String(i.text ?? ""), words = s.trim() ? s.trim().split(/\s+/).length : 0; return { characters: [...s].length, words, lines: s ? lines(s).length : 0, readingMinutes: Math.ceil(words / 230) }; },
    tests: [[{ text: "one two\nthree" }, { characters: 13, words: 3, lines: 2, readingMinutes: 1 }]],
  }),
];
