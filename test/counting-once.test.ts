// What every counting app repeats is in the format once (ADR 0204): `nextAt` and the `counting` blocks.
import { afterEach, expect, it, vi } from "vitest";
import { evaluate, MessageProcessor } from "@utopia/a2ui";
import { blockMap, blocksProblems, expandComponents, expandMessages } from "@utopia/spec/src/blocks";
import { CATALOG_IDS, utopiaCatalogSpec, type UtopiaPackage } from "@utopia/runtime/package";
import { newer } from "../scripts/app-needs.mjs";
import { checkV1 as check } from "./support/v1";

afterEach(() => { vi.useRealTimers(); });
const T = "2026-12-27T10:00:00.000Z", nextAt = (lists: unknown) => utopiaCatalogSpec.functions.nextAt.run({ lists }, {} as never);

it("nextAt is now, or just after the newest entry of any of the lists when that is dated later", () => {
  vi.useFakeTimers({ now: new Date(T) });
  const at = (...x: unknown[]) => x.map((v) => ({ at: v }));
  expect([nextAt([[], at("2026-12-27T09:00:00.000Z")]), nextAt([]), nextAt(undefined), nextAt([null, at(undefined, "", "soon")])]).toEqual([T, T, T, T]);
  expect(nextAt([at("2026-12-27T10:30:00.000Z", "2026-12-27T10:10:00.000Z"), at("2026-12-27T10:20:00.000Z")])).toBe("2026-12-27T10:30:00.001Z");
  expect(nextAt([at(T)])).toBe("2026-12-27T10:00:00.001Z"); // the same moment is not after it
});

const ask = { id: "ask", component: "CountQuestion", rows: "/apart", title: { "@path": "name" }, count: { "@path": "cups" }, run: "settle" };
const messages = (apart: object[], shut = false) => [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_IDS[0], dataModel: { apart, shut, tally: [] }, components: [{ id: "root", component: "Column", children: ["ask"] }, { ...ask, visible: { "@call": "not", args: { value: { "@path": "/shut" } } } }] } }];
type Def = Record<string, unknown> & { action: { event: { name: string; context: object } } };
/** The screen's parts once the block is laid out, and a value of theirs as it comes out for the whole screen or for one row. */
const show = (apart: object[], shut?: boolean) => {
  const p = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  expect(p.process(expandMessages(messages(apart, shut), blockMap(["counting"])) as never)).toEqual([]);
  const defs = p.getSurface("home")!.components as unknown as Record<string, Def>;
  return { defs, val: (v: unknown, row?: number) => evaluate(v, { data: { apart, shut }, scope: { base: row === undefined ? [] : ["apart", String(row)] }, functions: utopiaCatalogSpec.functions } as never) };
};
const tea = { id: "a", name: "Tea", cups: 3, other: 5 };
it("CountQuestion lists such rows with both numbers and runs the app's action with the one chosen", () => {
  const { defs, val } = show([{ ...tea, id: "z" }, tea]), said = (id: string) => val(defs[`ask__${id}`].text, 1);
  expect(defs.ask__list.children).toEqual({ path: "/apart", componentId: "ask__one" });
  expect(["t", "q", "a_t", "b_t"].map(said)).toEqual(["**Tea**", "Two of your devices had different numbers. Which is right?", "3", "5"]);
  expect(["a", "b"].map((b) => { const { name, context } = defs[`ask__${b}`].action.event; return [name, val(context, 1)]; })).toEqual([["settle", { id: "a", to: 3 }], ["settle", { id: "a", to: 5 }]]);
});
it("it is hidden without such rows, and while the app hides it", () => {
  const seen = (apart: object[], shut?: boolean) => { const { defs, val } = show(apart, shut); return val(defs.ask.visible); };
  expect([seen([tea]), seen([]), seen([tea], true)]).toEqual([true, false, false]);
});
it("`visible` on a block hides it, also one whose top component has none", () => {
  const [top] = expandComponents([{ id: "f", component: "Field", label: "A", value: "B", visible: { "@path": "/on" } }], blockMap(["layout"])) as Record<string, unknown>[];
  expect(top.visible).toEqual({ "@path": "/on" });
});

it("an app that uses it passes the check, and names nextAt for a Utopia without it", () => {
  const app = { utopia: { v: 1, id: "tea", icon: "tea", color: "#000000", permissions: [], blocks: ["counting"], actions: { settle: [{ add: "/tally", item: { at: { "@call": "nextAt", args: { lists: [{ "@path": "/tally" }] } }, item: { "@path": "/$event/id" }, amount: 0, to: { "@path": "/$event/to" } } }] } }, name: "Tea", description: "Cups of tea.", messages: messages([]) } as unknown as UtopiaPackage;
  expect([blocksProblems(["counting"], utopiaCatalogSpec.components), check(app), newer(app)]).toEqual([[], [], ["function:nextAt"]]);
});
