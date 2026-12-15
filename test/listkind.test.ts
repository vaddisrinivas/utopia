// utopia.model.<list>.kind: ordered, set, bag (U009).
import { describe, expect, it } from "vitest";
import { CATALOG_ID, lint, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

const app = (kind?: string, extra: object = {}): UtopiaPackage => ({
  name: "Tags", description: "Tags.",
  utopia: { v: 1, id: "tags", lists: { tags: { label: "text" } }, model: { tags: kind ? { kind } : {} }, actions: { add: [{ add: "/tags", item: { label: { "@path": "/$event/label" } } }], up: [{ move: "/tags", id: "x", by: -1 }] }, ...extra },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { tags: [{ id: "a", at: "t", label: "red" }] }, components: [{ id: "root", component: "Column", children: ["b", "c"] }, { id: "b", component: "Button", child: "bt", action: { event: { name: "add" } } }, { id: "bt", component: "Text", text: "Add" }, { id: "c", component: "Button", child: "ct", action: { event: { name: "up" } } }, { id: "ct", component: "Text", text: "Up" }] } }],
} as never);
const run = (p: UtopiaPackage, label: string) => { const rt = new AppRuntime(p, undefined, { save: () => {}, toast: () => {} }); rt.onAction({ version: "1.0", action: { name: "add", surfaceId: "home", sourceComponentId: "b", timestamp: "", context: { label } } } as never); return (rt.data.tags as { label: string }[]).map((t) => t.label); };

describe("list kinds", () => {
  it("a set ignores a row it already has, an ordered list and a bag keep repeats", () => {
    expect(run(app("set"), "red")).toEqual(["red"]);
    expect(run(app("set"), "blue")).toEqual(["red", "blue"]);
    expect(run(app("ordered"), "red")).toEqual(["red", "red"]);
    expect(run(app("bag"), "red")).toEqual(["red", "red"]);
    expect(run(app(), "red")).toEqual(["red", "red"]);
  });
  it("refuses an unknown kind and warns about reordering a set or bag", () => {
    expect(check(app("sett"))).toEqual([expect.stringContaining('kind "sett" isn\'t one of ordered, set, bag')]);
    expect(check(app("set"))).toEqual([]);
    expect(lint(app("set")).filter((w) => /^move:/.test(w))).toEqual([expect.stringContaining("tags is a set")]);
    expect(lint(app("ordered")).filter((w) => /^move:/.test(w))).toEqual([]);
  });
});
