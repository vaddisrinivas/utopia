// Todoist, YNAB and Keep are rows of packages/import/sources.json, read by one reader (rows.ts). The odd files: what their own parsers did, before they were data.
import { expect, it } from "vitest";
import { readRows } from "@utopia/import/rows";

const bare = (source: string, file: string) => readRows(source, file).map(({ $raw: _, ...r }) => r);

it("Todoist CSV: only tasks with words; an empty TYPE is no task; a file with no TYPE is all tasks", () => {
  expect(bare("todoist", "TYPE,CONTENT,PRIORITY\ntask,A,p1\nTask,B,2\n,C,\nsection,D,\ntask,  ,1\n")).toEqual([{ title: "A", priority: "p1" }, { title: "B", priority: 2 }]);
  expect(bare("todoist", "\uFEFFCONTENT\nA\n")).toEqual([{ title: "A" }]);
});
it("Todoist JSON: a due with no date in it is none, and every item says whether it is done", () => {
  expect(bare("todoist", JSON.stringify([{ content: null, due: {}, checked: 0 }, null, { content: "B", due: { string: "every day" }, completed_at: "2026" }]))).toEqual([{ title: "", done: false }, { title: "B", due: "every day", done: true }]);
});
it("YNAB: an amount that can't be read stays as written and is marked", () => {
  expect(bare("ynab", "Date,Payee,Outflow,Inflow\n2026-01-01,A,x,y\n2026-01-02,B,0.1,0.3\n,C,1,\n")).toEqual([{ name: "A", date: "2026-01-01", amount: "y / x", $unread: ["amount"] }, { name: "B", date: "2026-01-02", amount: 0.2 }]);
});
it("Keep: a checklist is done when all of it is, and the edit time stands in for a missing creation time", () => {
  expect(bare("keep", JSON.stringify({ listContent: [{ text: "a", isChecked: true }], userEditedTimestampUsec: 1_700_000_000_000_000 }))).toEqual([{ title: "", text: "[x] a", created: "2023-11-14T22:13:20.000Z", done: true }]);
});
