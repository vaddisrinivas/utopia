// ADR 0077: phone widgets and the watch show and count only the person's own rows, and an ask from a watch still reaches the row it names.
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";


const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });

const { library } = await import("@utopia/device/device");
const { widgetSnapshot } = await import("@utopia/device/home");
const { glance } = await import("@utopia/device/glance");
const { widgetsSnapshot } = await import("@utopia/device/widgetNodes");
const { page } = await import("@utopia/device/page");
const { voice } = await import("@utopia/device/voice");

const sample = [{ id: "s1", title: "Sample chore", done: false, mins: 90 }, { id: "s2", title: "Sample walk", done: false, mins: 30 }];
const mine = { id: "m1", title: "Call Ana", done: false, mins: 5 };
const pkg = (): UtopiaPackage => ({
  name: "Chores", description: "x",
  utopia: { v: 1, id: "chores", permissions: [], actions: {}, sample: ["items"], widget: [{ label: "minutes", value: "/total" }], computed: { "/total": { "@call": "sum", args: { list: { "@path": "/items" }, field: "mins" } } } } as never,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: sample }, components: [{ id: "root", component: "Text", text: "x" }] } }],
}) as UtopiaPackage;
const rows = () => library.data("chores")!.items as { id: string; done: boolean; $demo?: true }[];
/** The sample rows first, so a row picked by its place in a filtered list would be one of them. */
const addOwn = () => library.save("chores", { $demoTagged: true, items: [...sample.map((r) => ({ ...r, $demo: true })), mine] });
const sent = () => JSON.stringify([glance(), widgetSnapshot(), widgetsSnapshot()]);
beforeEach(() => {
  store.clear();
  library.install(pkg());
  library.grant("chores");
  library.pin("chores");
  page.set([{ id: "b1", type: "widget", app: "chores", widget: "glance", size: "m" }]);
});

describe("an app holding only sample rows", () => {
  it("shows its name with no rows, no numbers and nothing open, on widgets and the watch", () => {
    const g = glance();
    expect(g.items).toEqual([]);
    expect(g.apps[0].stats).toEqual([]);
    expect(g.apps[0].view).toEqual([{ t: "text", text: "Chores" }]);
    expect(widgetSnapshot().apps[0]).toMatchObject({ name: "Chores", stats: [] });
    expect(widgetsSnapshot().widgets[0].nodes).toEqual([]);
    expect(sent()).not.toContain("Sample");
  });
});

describe("sample rows beside the person's own", () => {
  beforeEach(addOwn);
  it("are left out of every list and number", () => {
    const g = glance();
    expect(g.items.map((i) => i.text)).toEqual(["Call Ana"]);
    expect(g.apps[0].stats).toEqual([{ label: "minutes", value: "5" }]);
    expect(widgetSnapshot().apps[0].stats).toEqual([{ label: "minutes", value: "5" }]);
    expect(sent()).not.toContain("Sample");
  });
  it("an item checked off from the watch is the one it showed", async () => {
    const item = glance().items[0];
    expect(await voice({ do: "check", app: item.app, item: item.key }, true, undefined, false, "watch")).toMatchObject({ ok: true, text: "Done: Call Ana" });
    expect(rows().map((r) => [r.id, r.done])).toEqual([["s1", false], ["s2", false], ["m1", true]]);
  });
});
