import { readFileSync } from "node:fs";
import { compile } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { canonical, graph, parseRename, rename, whereFrom } from "@utopia/spec/src/refactor";
import { lint } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";

const app = (id: string) => compile(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const jobs = app("client-jobs");

describe("canonical order (U079)", () => {
  it("is idempotent, keeps content, and orders keys the same whatever the input order", () => {
    const c = canonical(jobs), shuffled = Object.fromEntries(Object.entries(jobs).reverse()) as typeof jobs; // every key the app has (it grew `tests`, ADR 0109), in the opposite order
    expect(canonical(c)).toEqual(c);
    expect(JSON.stringify(canonical(shuffled))).toBe(JSON.stringify(c));
    expect(Object.keys(c).slice(0, 4)).toEqual(["name", "description", "messages", "utopia"]);
    expect(JSON.parse(JSON.stringify(c))).toEqual(jobs);
    expect(check(c)).toEqual([]);
  });
  it("puts your own keys last, sorted", () => expect(Object.keys(canonical({ utopia: { "x-b-q": 1, "x-a-z": 1, id: "i", v: 1 } }).utopia)).toEqual(["v", "id", "x-a-z", "x-b-q"]));
});

describe("rename (U074)", () => {
  it("renames an action where keys, settings and widgets name it, not another app's of the same name", () => {
    const base = { name: "A", description: "", messages: [], utopia: { v: 1, id: "a", actions: { go: [] }, keys: { n: "go", m: { action: "go", label: "Go" } }, settings: [{ type: "button", label: "Go", run: "go" }],
      widgets: [{ id: "w", actions: ["go"], buttons: [{ label: "x", app: "a", action: "go" }, { label: "y", app: "b", action: "go" }] }], contributes: { shortcuts: [{ label: "Go", action: "go" }] } } };
    const out = JSON.stringify(rename(base as never, parseRename("action:go=start")).app);
    expect(out.match(/"go"/g)).toEqual(['"go"']); // app b's own
    expect(out).toContain('"app":"b","action":"go"');
  });
  it("renames an action in its key, buttons, calls and schedules", () => {
    const act = Object.keys(jobs.utopia.actions).find((k) => JSON.stringify(jobs).includes(`"name":"${k}"`))!;
    const { app: out, changes } = rename(jobs, parseRename(`action:${act}=renamedAction`));
    expect(changes).toBeGreaterThan(1);
    expect(JSON.stringify(out)).not.toContain(`"${act}"`);
    expect(check(out)).toEqual([]);
    expect(lint(out as never)).toEqual(lint(jobs));
  });
  it("renames a component id wherever it is referenced", () => {
    const { app: out } = rename(jobs, parseRename("component:c_body=client_row"));
    expect(JSON.stringify(out)).not.toContain('"c_body"');
    expect(JSON.stringify(out)).toContain('"client_row"');
    expect(check(out)).toEqual([]);
  });
  it("renames a field in the shape, model, starting data, ops and row templates", () => {
    const { app: out, changes } = rename(jobs, parseRename("field:clients.email=mail"));
    expect(changes).toBeGreaterThan(3);
    expect((out as any).utopia.lists.clients.mail).toBe("text");
    expect((out as any).utopia.lists.clients.email).toBeUndefined();
    expect(JSON.stringify(out)).not.toMatch(/"@path":"email"/); // the collection's item view and actions read the new name too
    expect(JSON.stringify((out as any).utopia.model.clients.unique)).toContain("mail");
    expect(check(out)).toEqual([]);
    expect(lint(out as never).length).toBeLessThanOrEqual(lint(jobs).length);
  });
  it("follows a collection over a computed view of the list (a filter and sort of it), not one built from other lists", () => {
    const base = app("ad-spend"), field = Object.keys(base.utopia.lists.campaigns).find((k) => k !== "id" && JSON.stringify(base).includes(`"@path":"${k}"`))!;
    expect(base.messages[0].createSurface.components.find((c: any) => c.id === "list").children.path).toBe("/view/list"); // reads /campaigns through computed /view/list
    const reads = (a: unknown) => (JSON.stringify(a).match(new RegExp(`"@path":"${field}"`, "g")) ?? []).length;
    expect(reads(base)).toBeGreaterThan(0);
    const { app: out } = rename(base, parseRename(`field:campaigns.${field}=renamedField`));
    expect(reads(out)).toBe(0); // the item view's reads follow the rename
    expect(JSON.stringify(out)).toContain('"@path":"renamedField"');
    // a view that joins two lists has rows of neither: left alone
    const joined = JSON.parse(JSON.stringify(base)) as any;
    joined.utopia.lists.other = { id: "text", [field]: "text" };
    joined.utopia.computed["/view/list"] = { "@call": "concat", args: { a: { "@path": "/campaigns" }, b: { "@path": "/other" } } };
    for (const c of joined.messages[0].createSurface.components) if (c.id === "arr") c.children.path = "/view/list"; // the hand-arranged rows read /campaigns itself, so put them on the joined view too
    expect(reads(rename(joined, parseRename(`field:campaigns.${field}=renamedField`)).app)).toBe(reads(joined));
  });
  it("refuses what isn't there or is taken", () => {
    expect(() => rename(jobs, parseRename("action:nope=x"))).toThrow(/no action/);
    expect(() => rename(jobs, parseRename("component:c_body=j_body"))).toThrow(/already a component/);
    expect(() => rename(jobs, parseRename("field:clients.email=name"))).toThrow(/already a field/);
    expect(() => parseRename("oops")).toThrow();
  });
});

describe("dataflow graph (U075)", () => {
  it("links screens to data, buttons to actions, actions to data", () => {
    const g = graph(jobs);
    expect(g.some((e) => e.how === "reads" && e.from.startsWith("component ") && e.to === "data /clients")).toBe(true);
    expect(g.some((e) => e.how === "event" && e.from.startsWith("component ") && e.to.startsWith("action "))).toBe(true);
    expect(g.some((e) => e.how === "writes" && e.from.startsWith("action ") && e.to.startsWith("data /"))).toBe(true);
  });
  it("says what a value comes from", () => {
    const calc = { messages: [{ createSurface: { surfaceId: "m", dataModel: { a: 1, b: 2, total: 0 } } }], utopia: { actions: { bump: [{ inc: "/a" }] }, computed: { "/total": { "@call": "add", args: { a: { "@path": "/a" }, b: { "@path": "/b" } } } } } };
    expect(whereFrom(calc, "/total")).toEqual(expect.arrayContaining(["/total ← computed /total", "  /a ← action bump", "  /a ← starting data", "  /b ← starting data"]));
  });
});
