// The words a Notion property shows today, every type.
import { describe, expect, it } from "vitest";
import { propText } from "@utopia/blocks/notionView";

const rt = (s: string) => [{ type: "text", text: { content: s }, plain_text: s }];
const day = { start: "2026-12-01T10:00:00Z", end: "2026-12-03" };

describe("propText", () => {
  it.each<[string, unknown, string]>([
    ["nothing", undefined, ""],
    ["a title", { type: "title", title: rt("T") }, "T"],
    ["rich text", { type: "rich_text", rich_text: [...rt("a"), ...rt("b")] }, "ab"],
    ["a number", { type: "number", number: 0 }, "0"],
    ["no number", { type: "number", number: null }, ""],
    ["a select", { type: "select", select: { name: "s" } }, "s"],
    ["no select", { type: "select", select: null }, ""],
    ["a status", { type: "status", status: { name: "s" } }, "s"],
    ["no status", { type: "status", status: null }, ""],
    ["several", { type: "multi_select", multi_select: [{ name: "a" }, { name: "b" }] }, "a, b"],
    ["a date", { type: "date", date: { start: "2026-12-01", end: null } }, "2026-12-01"],
    ["a span", { type: "date", date: day }, "2026-12-01 → 2026-12-03"],
    ["no date", { type: "date", date: null }, ""],
    ["people by name, address or id", { type: "people", people: [{ name: "N", id: "1" }, { person: { email: "e@x.test" }, id: "2" }, { id: "u" }, { name: "M", person: { email: "m@x.test" } }] }, "N, e@x.test, u, M"],
    ["an empty rollup list", { type: "rollup", rollup: { type: "array", array: [] } }, "0"],
    ["files", { type: "files", files: [{ name: "a" }, {}] }, "a, "],
    ["ticked", { type: "checkbox", checkbox: true }, "✓"],
    ["not ticked", { type: "checkbox", checkbox: false }, ""],
    ["a link", { type: "url", url: "u" }, "u"],
    ["no link", { type: "url", url: null }, ""],
    ["an address", { type: "email", email: "e" }, "e"],
    ["no address", { type: "email", email: null }, ""],
    ["a phone", { type: "phone_number", phone_number: "1" }, "1"],
    ["no phone", { type: "phone_number", phone_number: null }, ""],
    ["a formula's words", { type: "formula", formula: { type: "string", string: "s" } }, "s"],
    ["a formula with none", { type: "formula", formula: { type: "string", string: null } }, ""],
    ["a formula's number", { type: "formula", formula: { type: "number", number: 2 } }, "2"],
    ["a formula with no number", { type: "formula", formula: { type: "number", number: null } }, ""],
    ["a formula that is true", { type: "formula", formula: { type: "boolean", boolean: true } }, "✓"],
    ["a formula that is false", { type: "formula", formula: { type: "boolean", boolean: false } }, ""],
    ["a formula's date", { type: "formula", formula: { type: "date", date: day } }, "2026-12-01"],
    ["a formula with no date", { type: "formula", formula: { type: "date", date: null } }, ""],
    ["linked rows are counted", { type: "relation", relation: [{ id: "a" }, { id: "b" }] }, "2"],
    ["no linked rows", { type: "relation", relation: [] }, ""],
    ["a rollup number", { type: "rollup", rollup: { type: "number", number: 3 } }, "3"],
    ["a rollup with no number", { type: "rollup", rollup: { type: "number", number: null } }, ""],
    ["a rollup date", { type: "rollup", rollup: { type: "date", date: day } }, "2026-12-01"],
    ["a rollup with no date", { type: "rollup", rollup: { type: "date", date: null } }, ""],
    ["a rollup list", { type: "rollup", rollup: { type: "array", array: [1, 2, 3] } }, "3"],
    ["made", { type: "created_time", created_time: "c" }, "c"],
    ["edited", { type: "last_edited_time", last_edited_time: "l" }, "l"],
    ["made by a name", { type: "created_by", created_by: { name: "N" } }, "N"],
    ["edited by an address", { type: "last_edited_by", last_edited_by: { person: { email: "e" } } }, "e"],
    ["made by an id", { type: "created_by", created_by: { id: "i" } }, "i"],
    ["made by nobody", { type: "created_by" }, ""],
    ["a type nobody knows", { type: "button" }, ""],
  ])("%s", (_, v, out) => expect(propText(v as never)).toBe(out));
});
