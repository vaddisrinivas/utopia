// @vitest-environment jsdom
// The Board block: moves between columns and places, rules on a move, columns (add, rename, reorder, WIP, remove), several boards, and the rendered board.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { utopiaRendererCatalog } from "@utopia/kit/catalog/utopiaCatalog";
import { addColumn, applyRules, columnsFor, columnsOf, lay, moveCard, nudge, over, removeColumn, renameColumn, setWip, shiftColumn, type Card } from "@utopia/blocks/board";
import { utopiaCatalogSpec, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";

const s = { field: "stage" };
const cards: Card[] = [
  { id: "a", title: "A", stage: "Todo" }, { id: "b", title: "B", stage: "Doing" }, { id: "c", title: "C", stage: "Todo" }, { id: "d", title: "D", stage: "Done" },
];
const cols = columnsOf(["Todo", "Doing", "Done"]);
const ids = (l: Card[]) => l.map((k) => `${String(k.id)}:${String(k.stage)}`).join(" ");

describe("moves", () => {
  it("drops a card in another column, before a card or last; reorders inside a column", () => {
    expect(ids(moveCard(cards, "a", "Doing", s))).toBe("b:Doing a:Doing c:Todo d:Done"); // last in Doing
    expect(ids(moveCard(cards, "a", "Doing", s, "b"))).toBe("a:Doing b:Doing c:Todo d:Done"); // before B
    expect(ids(moveCard(cards, "c", "Todo", s, "a"))).toBe("c:Todo a:Todo b:Doing d:Done"); // reorder
    expect(ids(moveCard(cards, "a", "Todo", s))).toBe("b:Doing c:Todo a:Todo d:Done"); // to the end of its own column
    expect(moveCard(cards, "zz", "Done", s)).toBe(cards);
    expect(moveCard(cards, "a", "Done", s, "a")).toBe(cards);
    expect(ids(nudge(cards, "c", -1, cols, s))).toBe("c:Todo a:Todo b:Doing d:Done");
    expect(ids(nudge(cards, "a", 1, cols, s))).toBe("b:Doing c:Todo a:Todo d:Done");
    expect(nudge(cards, "a", -1, cols, s)).toBe(cards); // already first
    const tagged = [{ id: "x", stage: ["Todo"] }];
    expect(moveCard(tagged, "x", "Done", s)[0].stage).toEqual(["Done"]); // a chips value stays a list
  });
  it("lays cards out per column, unknown columns into the first, and per board", () => {
    const l = lay([...cards, { id: "e", stage: "Gone" }], cols, s);
    expect([...l].map(([k, v]) => `${k}=${v.map((x) => x.id).join("")}`)).toEqual(["Todo=ace", "Doing=b", "Done=d"]);
    const two = [{ id: "1", stage: "Todo", board: "Home" }, { id: "2", stage: "Todo", board: "Work" }];
    expect(lay(two, cols, { ...s, board: "Work" }).get("Todo")!.map((x) => x.id)).toEqual(["2"]);
    expect(ids(moveCard([...two, { id: "3", stage: "Done", board: "Home" }], "1", "Done", { ...s, board: "Home" }))).toBe("2:Todo 3:Done 1:Done");
  });
  it("runs workflow rules on the moved card: moved to Done sets completed", () => {
    const rules = [{ when: "changed" as const, field: "stage", is: "Done", set: { done: "{date}", closed: "true" } }];
    const at = Date.UTC(2026, 11, 10, 12);
    const [moved] = moveCard([{ id: "a", stage: "Doing", done: "", closed: false }], "a", "Done", s, undefined, rules, at);
    expect(moved).toMatchObject({ stage: "Done", done: "2026-12-10", closed: true });
    expect(moveCard([{ id: "a", stage: "Todo", done: "" }], "a", "Doing", s, undefined, rules, at)[0].done).toBe(""); // not Done: nothing
    expect(applyRules([{ field: "stage", set: { by: "{who}" } }], { stage: "A", who: "Ana" }, { stage: "B", who: "Ana" })).toMatchObject({ by: "Ana" });
  });
});

describe("columns", () => {
  it("adds, renames (cards follow), reorders, limits and removes only empty ones", () => {
    expect(addColumn(cols, " Review ").map((c) => c.name)).toEqual(["Todo", "Doing", "Done", "Review"]);
    expect(addColumn(cols, "Done")).toBe(cols);
    const r = renameColumn(cols, cards, "Todo", "Backlog", s);
    expect(r.columns.map((c) => c.name)).toEqual(["Backlog", "Doing", "Done"]);
    expect(ids(r.cards)).toBe("a:Backlog b:Doing c:Backlog d:Done");
    expect(renameColumn(cols, cards, "Todo", "Done", s).columns).toBe(cols); // taken
    expect(shiftColumn(cols, "Done", -1).map((c) => c.name)).toEqual(["Todo", "Done", "Doing"]);
    expect(shiftColumn(cols, "Todo", -1)).toBe(cols);
    const w = setWip(cols, "Doing", 2);
    expect(w[1].wip).toBe(2);
    expect([over(w[1], 2), over(w[1], 3), over(cols[0], 99)]).toEqual([false, true, false]);
    expect(setWip(w, "Doing", "")[1].wip).toBe("");
    expect(removeColumn(cols, cards, "Doing", s)).toBe(cols); // has a card
    expect(removeColumn(addColumn(cols, "Review"), cards, "Review", s).map((c) => c.name)).toEqual(["Todo", "Doing", "Done"]);
  });
  it("gives a board its own columns the first time they change, leaving the others' alone", () => {
    const mine = addColumn(cols, "QA", "Work");
    expect(columnsFor(mine, "Work").map((c) => c.name)).toEqual(["Todo", "Doing", "Done", "QA"]);
    expect(columnsFor(mine, "Home").map((c) => c.name)).toEqual(["Todo", "Doing", "Done"]);
    expect(columnsFor(mine).map((c) => c.name)).toEqual(["Todo", "Doing", "Done"]);
  });
});

const pkg = (data: Record<string, unknown>, board: Record<string, unknown>) => ({
  name: "B", description: "", utopia: { v: 1, id: "b" },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: utopiaCatalogSpec.id, dataModel: data, components: [{ id: "root", component: "Board", data: { "@path": "/cards" }, ...board }] } }],
}) as unknown as UtopiaPackage;

describe("the Board component", () => {
  const data = { cards: [{ id: "a", title: "Write spec", stage: "Todo", owner: "Ana", due: "2020-01-01", priority: "High" }, { id: "b", title: "Ship", stage: "Doing" }],
    columns: [{ name: "Todo" }, { name: "Doing", wip: 1 }, { name: "Done" }], checks: [{ id: "k", card: "a", done: true }, { id: "l", card: "a", done: false }] };
  const props = { columns: { "@path": "/columns" }, labels: ["priority"], checks: { "@path": "/checks" }, rules: [{ field: "stage", is: "Done", set: { done: "{date}" } }] };
  const mount = () => {
    const p = pkg(data, props), processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    expect(check(p)).toEqual([]);
    expect(processor.process(p.messages)).toEqual([]);
    render(<A2uiSurface processor={processor} surfaceId="home" catalogs={[utopiaRendererCatalog]} />);
    return () => processor.getSurface("home")!.data as typeof data;
  };
  it("draws columns, counts with WIP, labels, assignee, due and checklist progress", () => {
    mount();
    for (const t of ["Todo", "Doing", "Done", "Write spec", "High", "Ana", "1/2", "Drop cards here"]) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    expect(screen.getByText("1/1")).toBeTruthy(); // Doing: one of a limit of one
  });
  it("offers no move past the first or the last column", () => {
    mount();
    const moves = (name: string) => { fireEvent.click(screen.getByRole("button", { name: `Edit column ${name}` })); const has = ["left", "right"].filter((d) => screen.queryByRole("button", { name: `Move column ${d}` })); fireEvent.click(screen.getByRole("button", { name: "Done editing column" })); return has; };
    expect(["Todo", "Doing", "Done"].map(moves)).toEqual([["right"], ["left", "right"], ["left"]]);
  });
  it("a column's new name and limit are saved by the check button too", () => {
    const now = mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit column Todo" }));
    fireEvent.change(screen.getByLabelText("Column name"), { target: { value: "Next" } });
    fireEvent.change(screen.getByLabelText("Work-in-progress limit"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Done editing column" }));
    expect(JSON.stringify(now())).toMatch(/"name":"Next"[^}]*"wip":3|"wip":3[^}]*"name":"Next"/);
    expect(now().cards.find((k) => k.id === "a")).toMatchObject({ stage: "Next" });
  });
  it("moves a card with its arrow, writes the list, and runs the rule", () => {
    const now = mount();
    fireEvent.click(screen.getByLabelText("Move Ship to Done"));
    expect(now().cards.find((k) => k.id === "b")).toMatchObject({ stage: "Done", done: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
    fireEvent.click(screen.getByLabelText("Move Write spec to Doing"));
    expect(now().cards[0]).toMatchObject({ id: "a", stage: "Doing" });
  });
  it("adds a column from the last tile", () => {
    const now = mount();
    const f = screen.getByLabelText("New column name");
    fireEvent.change(f, { target: { value: "Review" } });
    fireEvent.keyDown(f, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(now().columns.map((c) => c.name)).toEqual(["Todo", "Doing", "Done", "Review"]);
  });
});
