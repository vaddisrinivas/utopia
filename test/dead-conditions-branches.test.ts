// scripts/lib/dead-conditions.ts, what it says for each shape of condition: recorded sentence for sentence.
import { expect, it } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { deadConditions } from "../scripts/lib/dead-conditions";

const path = (p: string) => ({ "@path": p }), call = (name: string, args: object) => ({ "@call": name, args });
const iff = (condition: unknown) => call("if", { condition, then: "a", else: "b" }), eq = (a: unknown, b: unknown) => call("eq", { a, b });
const rows = [{ id: "1", name: "Tea", done: false, flag: "true", tags: ["x"], n: 2, gone: null }];
const data = { rows, ui: { name: "x", tab: "all", word: "true", empty: "", list: ["a"], n: 1, on: false, typed: "", written: "w" }, tags: ["a"], none: {} };
const conditions: unknown[] = [
  "plain", "two ${/ui/name} words", "${/ui/name}", "false", ["a"], 3, true, null,
  path("/ui/name"), path("/ui/tab"), path("/ui/word"), path("/ui/empty"), path("/ui/list"), path("/ui/n"), path("/ui/typed"), path("/ui/written"), path("/tags"), path("/rows/0/name"), path("/$x"), path("/computed"), path("/ui/open"), path("/ui/obj"),
  path("name"), path("/$event/item/name"), path("tags"),
  call("join", {}), call("sorted", {}), call("sum", {}), call("unknown", {}),
];
const comps = [
  { id: "root", component: "Column", children: [] },
  { id: "l", component: "Column", children: { componentId: "r", "@path": "/rows" } },
  { id: "r", component: "Card", child: "rr", children: ["rr", 5] },
  { id: "rr", component: "Text", text: ["name", "done", "flag", "tags", "n", "gone", "id"].map((f) => iff(path(f))), visible: path("name"), if: path("tags") },
  { id: "t", component: "TextField", variant: "number", value: path("/ui/typed") },
  { id: "g", component: "Game", text: iff("never read") },
  { id: "p", component: "ChoicePicker", options: [{ label: "A", value: "a" }], value: path("/ui/written") },
];
const app = (o: { actions?: object; computed?: object; extra?: object[]; settings?: object[]; triggers?: unknown }) => ({
  name: "T", messages: [{ createSurface: { surfaceId: "home", components: [...comps, ...(o.extra ?? [])], dataModel: data } }],
  utopia: { id: "t", actions: o.actions ?? {}, computed: o.computed ?? {}, settings: o.settings, triggers: o.triggers },
}) as unknown as UtopiaPackage;

it("says the same of every shape of condition", () => {
  expect(conditions.map((c) => deadConditions(app({ computed: { "/view/a": iff(c) } })).filter((s) => s.startsWith("computed")))).toMatchSnapshot();
});
it("says the same of not, and, or, eq, if, each and what ops write", () => {
  const text = path("/ui/name");
  expect(deadConditions(app({
    computed: {
      "/view/not": call("not", { value: text }), "/view/and": call("and", { values: [text, path("/ui/on")] }), "/view/or": call("or", { values: text }),
      "/view/eq": [eq(path("/ui/tab"), "old"), eq("older", path("/ui/tab")), eq(path("/ui/tab"), "all"), eq(path("/ui/list/0"), "z"), eq(path("/ui/list"), ["a"]), eq(path("/ui/tab"), ""), eq(path("/ui/gone"), false), eq(path("/ui/n"), false), eq(path("/ui/tab"), null), eq(path("/ui/tab"), "${x}"), eq(path("name"), "q"), eq(path("/ui/n"), 2), eq(path("/ui/name"), { k: 1 })],
      "/rows/shown": path("/rows"),
    },
    actions: { a: [{ each: path("/rows"), do: [{ if: path("/$event/item/name"), then: [{ set: "/ui/a", to: 1 }] }] }, { if: path("/ui/written"), then: [] }], b: [{ set: "/ui/set", to: call("if", { then: "s", else: "t" }) }, { set: "/ui/obj", to: { deep: "d", p: path("/x") } }, { set: "/ui/dyn/${k}", to: 1 }, { toggle: "/ui/flip" }, { into: "/ui/open" }, { set: "/ui/arr", to: [path("/x")] }] },
    settings: [{ path: "/ui/word" }], triggers: [{ set: "/ui/empty", to: "filled" }],
    extra: [{ id: "c", component: "Text", text: [iff(path("/ui/word")), iff(path("/ui/empty")), iff(path("/ui/set")), iff(path("/ui/obj/deep")), eq(path("/ui/set"), "u"), eq(path("/ui/flip"), true)] }],
  }))).toMatchSnapshot();
});
