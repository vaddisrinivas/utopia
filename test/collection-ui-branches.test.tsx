// @vitest-environment jsdom
// What a collection (a List with `item`) shows and does today on each kind of screen, every branch: an outline of roles, names and words.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { utopiaRendererCatalog } from "@utopia/kit/catalog/utopiaCatalog";
import { utopiaCatalogSpec } from "@utopia/runtime/package";

const env = vi.hoisted(() => ({ cls: "expanded", width: 1200, tv: false, car: false, os: "web" }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("react-native", async (o) => { const rn = await o<any>(); return { ...rn, useWindowDimensions: () => ({ width: env.width, height: 800, scale: 1, fontScale: 1 }), Platform: { ...rn.Platform, get OS() { return env.os; }, select: rn.Platform.select } }; });
vi.mock("@utopia/core/layout", async (o) => ({ ...(await o<object>()), useWindowClass: () => env.cls }));
vi.mock("@utopia/util/tv", async (o) => ({ ...(await o<object>()), isTV: () => env.tv }));
vi.mock("@utopia/native/car", async (o) => ({ ...(await o<object>()), readCar: () => ({ car: env.car }) }));
vi.mock("expo-image", async (o) => ({ ...(await o<object>()), Image: ({ source, accessibilityLabel }: any) => <i>picture of {accessibilityLabel} from {source.uri}</i> }));
vi.mock("@utopia/core/ui", async (o) => ({ ...(await o<object>()), Menu: ({ open, title, items, onClose }: any) => (open ? <menu aria-label={title}>{items.map((i: any, k: number) => <li key={k} onClick={() => (i.onPress(), onClose())}>{[i.label, i.a11y, i.icon, i.danger && "danger", i.ask && `asks ${i.ask.title} ${i.ask.yes}`].filter(Boolean).join(" | ")}</li>)}</menu> : null) }));
vi.mock("@utopia/kit/components/gridEdit", () => ({ gridcell: { role: "gridcell" }, useGridKeys: () => () => undefined,
  GridCell: ({ m, base, name, at }: any) => <i>cell {m.field} {name} at {at.join(",")} saved {String(base)}</i>, GridAdd: ({ add }: any) => <i>add {add ? "yes" : "no"}</i>, GridRemove: () => <i>remove</i>, GridTotals: ({ lead, tail }: any) => <i>totals {lead} {tail}</i> }));

afterEach(() => { cleanup(); Object.assign(env, { cls: "expanded", width: 1200, tv: false, car: false, os: "web" }); });

type O = Record<string, any>;
const SCREENS: Record<string, Partial<typeof env>> = { desktop: {}, tablet: { cls: "medium" }, phone: { cls: "compact" }, tv: { tv: true }, watch: { cls: "compact", width: 300 }, car: { car: true }, android: { cls: "compact", os: "android" } };
/** Each element that has a role, a name, a state or words of its own, indented. */
function outline(el: Element, depth = 0): string[] {
  const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
  const state = ["role", "aria-label", "aria-checked", "aria-sort", "aria-hidden"].map((a) => (el.hasAttribute(a) ? `${a.replace("aria-", "")}=${el.getAttribute(a)}` : ""));
  const said = [el.tagName === "DIV" ? "" : el.tagName.toLowerCase(), ...state, own && `"${own}"`].filter(Boolean).join(" ");
  return [...(said ? [`${"  ".repeat(depth)}${said}`] : []), ...[...el.children].flatMap((k) => outline(k, depth + (said ? 1 : 0)))];
}
function show(list: O, data: O, screen = "desktop", extra: O[] = []) {
  Object.assign(env, SCREENS[screen]);
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec, utopiaCatalogSpec] });
  expect(processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: utopiaCatalogSpec.id, components: [{ id: "root", component: "List", children: { componentId: "tpl", path: "/l" }, ...list }, { id: "tpl", component: "Text", text: "t" }, ...extra], dataModel: data } }])).toEqual([]);
  const sent: O[] = [];
  const r = render(<A2uiSurface processor={processor} surfaceId="s" catalogs={[utopiaRendererCatalog]} onAction={(m: any) => sent.push([m.action.name, m.action.context])} />);
  const q = (label: string) => r.container.querySelector(`[aria-label="${label}"]`)!;
  return { r, q, sent, data: () => processor.getSurface("s")!.data as O, lines: () => outline(r.container) };
}
const click = (el: Element) => act(() => void fireEvent.click(el));
const menuClick = (r: ReturnType<typeof show>["r"], word: string) => click([...r.container.querySelectorAll("li")].find((l) => l.textContent!.startsWith(word))!);
const ev = (name: string) => ({ event: { name, context: { id: { "@path": "id" } } } });
const full = {
  item: { title: "name", sub: "note", icon: "i", color: "col", avatar: "av", image: "img", meta: ["when", "nobody", { field: "done", editable: "check", label: "Done" }] },
  primary: { label: "Open", action: ev("open") }, actions: [{ label: "Pin", icon: "pin", action: ev("pin") }, { label: "Delete", danger: true, action: ev("del") }, { label: "Hidden", visible: false, action: ev("no") }],
  select: { "@path": "/sel" }, bulk: [{ label: "All done", action: { event: { name: "bulk" } } }, { label: "Wipe", danger: true, action: { event: { name: "wipe" } } }, { label: "Never", visible: false }],
};
const rows = { sel: [], l: [{ id: "1", name: "b", note: "n1", i: "star", col: "red", av: "zed", img: "https://nowhere.test/x.png", when: "10.5", done: true }, { id: "2", name: "a", when: "10.25", done: false }, { name: "c" }] };

describe("Collection", () => {
  it.each(Object.keys(SCREENS))("every part on a %s", (screen) => expect(show(full, rows, screen).lines()).toMatchSnapshot());

  it.each(Object.keys(SCREENS))("rows ticked on a %s", (screen) => expect(show(full, { ...rows, sel: ["1", "2", "2x"] }, screen).lines()).toMatchSnapshot());

  it.each(["desktop", "phone", "tablet"])("a bare list, an empty one and one whose item holds controls on a %s", (screen) => {
    expect(show({ item: {} }, { l: [{ name: "a" }, { x: "shown instead" }] }, screen).lines()).toMatchSnapshot("bare");
    cleanup();
    expect(show({ item: {} }, { l: "none" }, screen).lines()).toMatchSnapshot("empty");
    cleanup();
    expect(show({ item: { title: "name" }, tap: false, primary: { label: "Open a", action: ev("open") }, actions: [{ label: "x", action: ev("x") }, { label: "y", action: ev("y") }], select: { "@path": "/sel" } }, { sel: ["a"], l: [{ id: "a", name: "a" }] }, screen).lines()).toMatchSnapshot("controls ticked");
    cleanup();
    expect(show({ item: { title: "name" }, tap: false, primary: { label: "Edit", a11y: "Change", action: ev("open") } }, { l: [{ id: "a", name: "a" }] }, screen).lines()).toMatchSnapshot("controls");
  });

  it("a lone action is the main one, unless it destroys", () => {
    const one = show({ item: {}, actions: [{ label: "Go", action: ev("go") }] }, { l: [{ id: "1", name: "a" }] }, "phone");
    click(one.q("a"));
    expect(one.sent).toEqual([["go", { id: "1" }]]);
    cleanup();
    for (const list of [{ item: {}, actions: [{ label: "Del", danger: true, action: ev("del") }] }, { item: {}, primary: { label: "Del", danger: true, action: ev("del") }, actions: [{ label: "x", action: ev("x") }] }]) {
      const two = show(list, { l: [{ id: "1", name: "a" }] }, "phone");
      click(two.q("a"));
      expect([two.sent, two.lines()]).toMatchSnapshot();
      cleanup();
    }
  });

  it("a desktop table sorts by a heading, up then down, numbers as numbers", () => {
    const t = show({ item: { meta: [{ field: "n", editable: true, label: "Num" }, { field: "t", editable: true, label: "Text" }] } }, { l: [{ id: "1", name: "b", n: "10.5" }, { id: "2", name: "a10", n: "10.25" }, { id: "3", name: "a9", n: "x" }] });
    const names = () => t.lines().filter((l) => l.includes("cell n ")).map((l) => l.trim().split(" ")[3]);
    const head = (word: string) => [...t.r.container.querySelectorAll('[role="columnheader"]')].find((h) => h.textContent!.startsWith(word))!;
    const seen = [names()];
    for (const word of ["Name", "Name", "Num", "Num", "Name"]) { click(head(word)); seen.push(names(), [head(word).textContent!, head(word).getAttribute("aria-sort")!]); }
    expect(seen).toMatchSnapshot();
  });

  it("ticking, ticking all, the bulk bar and Cancel write the list of ids", () => {
    const t = show(full, { ...rows, sel: [] });
    const seen: unknown[] = [];
    for (const name of ["Select b", "Select a", "Select b", "Select all", "Select all"]) { click(t.q(name)); seen.push(t.data().sel); }
    click(t.q("Select a"));
    for (const word of ["All done", "Wipe", "Cancel"]) click([...t.r.container.querySelectorAll('[role="toolbar"] [role="button"]')].find((b) => b.textContent === word)!);
    expect([seen, t.data().sel, t.sent]).toMatchSnapshot();
  });

  it("the row's menu runs its actions and starts a selection", () => {
    const t = show(full, rows, "tablet");
    click(t.q("More for b"));
    const open = t.lines().filter((l) => /menu|li/.test(l));
    menuClick(t.r, "Pin");
    click(t.q("More for a"));
    menuClick(t.r, "Select");
    expect([open, t.sent, t.data().sel, t.lines()]).toMatchSnapshot();
    click(t.q("a"));
    click(t.q("b"));
    expect(t.data().sel).toEqual(["1"]); // a tap now ticks: "a" off, "b" on
  });

  it("tapping a row: the main action, else its menu, else nothing", () => {
    const main = show(full, rows, "phone");
    click(main.q("b"));
    expect(main.sent).toEqual([["open", { id: "1" }]]);
    cleanup();
    const menu = show({ item: {}, actions: [{ label: "x", action: ev("x") }, { label: "y", action: ev("y") }] }, { l: [{ name: "a" }] }, "phone");
    click(menu.q("a"));
    expect(menu.lines().filter((l) => /menu|li/.test(l))).toMatchSnapshot();
    cleanup();
    const none = show({ item: {} }, { l: [{ name: "a" }] }, "phone");
    click(none.q("a"));
    expect([none.sent, none.lines()]).toMatchSnapshot();
  });

  it("a click on a row with its own controls runs the main action, but not on a button", () => {
    for (const screen of ["desktop", "phone"]) {
      const t = show({ item: { title: "name" }, tap: false, primary: { label: "Open", action: ev("open") } }, { l: [{ id: "1", name: "a" }] }, screen);
      const word = [...t.r.container.querySelectorAll("*")].find((e) => e.textContent === "a" && !e.children.length)!;
      click(word);
      expect(t.sent).toEqual([["open", { id: "1" }]]);
      click(t.q("Open a"));
      expect(t.sent).toEqual([["open", { id: "1" }], ["open", { id: "1" }]]);
      cleanup();
    }
  });

  it("a grid: cells by place in the sorted list, saved in the list it is a view of, with add and remove", () => {
    const data = { all: [{ id: "2" }, { id: "1" }], l: [{ id: "1", name: "a", q: 1 }, { id: "9", name: "b" }, { name: "c" }] };
    const grid = { list: "/all", add: { label: "Add", action: ev("add") }, remove: { action: ev("rm") } };
    expect(show({ item: { edit: true, meta: ["q"] }, grid, select: { "@path": "/sel" } }, { ...data, sel: [] }).lines()).toMatchSnapshot("edit");
    cleanup();
    expect(show({ item: { meta: [{ field: "q", editable: true, total: true }] }, grid: { list: "/none" } }, data).lines()).toMatchSnapshot("no stored list");
    cleanup();
    expect(show({ item: { edit: true }, grid: { add: grid.add } }, { l: [] }).lines()).toMatchSnapshot("empty grid keeps Add");
  });

  it("an item view is shown as cards on a desktop and rows elsewhere; showings of one event keep their own keys", () => {
    const list = { item: { view: "v", meta: ["x"] }, primary: { label: "Open", action: ev("open") } };
    const data = { l: [{ id: "e", occ: 1, key: "e1", name: "a", x: "1" }, { id: "e", occ: 1, key: "e2", name: "a", x: "2" }] };
    const extra = [{ id: "v", component: "Text", text: { "@path": "x" } }];
    expect(show(list, data, "desktop", extra).lines()).toMatchSnapshot("cards");
    cleanup();
    expect(show(list, data, "phone", extra).lines()).toMatchSnapshot("rows");
  });

  /** A pointer down, across by `dx` (a mouse here: the row counts from the page's left edge), and up. */
  const swipe = (el: Element, dx: number, dy = 0) => {
    const at = { button: 0, buttons: 1, clientX: dx, clientY: dy };
    act(() => void fireEvent.mouseDown(el, { button: 0, buttons: 1 }));
    for (let k = 0; k < 2; k++) act(() => void fireEvent.mouseMove(el, at));
    const seen = el.ownerDocument.body.textContent!;
    act(() => void fireEvent.mouseUp(el, { ...at, buttons: 0 }));
    return seen;
  };

  it("a swipe runs the first or second action; a destructive one opens the menu", () => {
    const list = { item: {}, primary: { label: "Open", action: ev("open") }, actions: [{ label: "One", action: ev("one") }, { label: "Two", danger: true, action: ev("two") }] };
    const t = show(list, { l: [{ id: "1", name: "a" }] }, "phone");
    const seen = [[-200], [-40], [200], [5, 100]].map(([dx, dy]) => { const during = swipe(t.q("a"), dx, dy); const out = [dx, during, t.sent.splice(0), t.lines().filter((l) => /menu|li/.test(l)).length]; const open = t.r.container.querySelector("li"); if (open) click(open); t.sent.length = 0; return out; });
    expect(seen).toMatchSnapshot();
  });

  it("a lone action is the tap, so there is nothing to swipe to", () => {
    const one = show({ item: {}, actions: [{ label: "One", action: ev("one") }] }, { l: [{ id: "1", name: "a" }] }, "phone");
    swipe(one.q("a"), 200);
    swipe(one.q("a"), -200);
    expect(one.sent).toEqual([]);
  });

  it("pictures, icons with no colour, spoken names, and a hovered row", () => {
    const list = { item: { icon: "i", image: "img", meta: [{ field: "done", editable: "check", label: "Done" }] }, primary: { label: "Edit", a11y: "Change a", action: ev("open") } };
    const t = show(list, { l: [{ id: "1", name: "a", i: "star", img: "data:image/png;base64,AAAA", done: false }, { id: "2", name: null, note: null }] }, "phone");
    expect(t.lines()).toMatchSnapshot();
    act(() => void fireEvent.mouseEnter(t.q("a")));
    cleanup();
    expect(show({ ...list, tap: false }, { l: [{ id: "1", name: "a" }] }, "desktop").lines()).toMatchSnapshot();
  });

  it("names and menus where little is given", () => {
    const list = { item: { meta: [{ field: "done", editable: "check", label: "Done" }] }, primary: { label: "Edit", a11y: "Change", action: ev("open") } };
    const data = { l: [{ id: "1", name: "a", done: false }, { id: "2" }] };
    expect(show(list, data, "desktop").lines()).toMatchSnapshot("table");
    cleanup();
    expect(show(list, data, "phone").lines()).toMatchSnapshot("phone, nothing ticked off");
    cleanup();
    expect(show({ item: {}, primary: { label: "Edit", a11y: { "@path": "/none" }, action: ev("open") } }, data, "desktop").lines()).toMatchSnapshot("an empty spoken name");
    cleanup();
    const extra = [{ id: "v", component: "Text", text: "seen" }];
    for (const tap of [true, false]) for (const screen of ["desktop", "phone"]) {
      expect(show({ item: { view: "v" }, tap }, data, screen, extra).lines()).toMatchSnapshot(`no actions, ${screen}, ${tap}`);
      cleanup();
    }
  });

  it("cards and rows with their own controls open their menu when held", () => {
    const list = { item: { view: "v" }, actions: [{ label: "x", action: ev("x") }, { label: "y", action: ev("y") }] };
    const data = { l: [{ id: "1", name: "zz" }] }, extra = [{ id: "v", component: "Text", text: "seen" }];
    for (const [tap, screen] of [[true, "desktop"], [false, "desktop"], [false, "phone"]] as const) {
      const t = show({ ...list, tap, primary: tap ? undefined : { label: "Edit", a11y: "Change", action: ev("open") } }, data, screen, extra);
      act(() => void fireEvent.contextMenu(t.r.container.querySelector('[role="row"]') ?? [...t.r.container.querySelectorAll("*")].find((e) => e.textContent === "seen" && !e.children.length)!));
      expect(t.lines()).toMatchSnapshot(`${screen} ${tap}`);
      cleanup();
    }
  });

  it("a named list is a group", () => {
    expect(show({ item: {}, "@accessibility": { label: "Things" } }, { l: [] }).lines()).toMatchSnapshot();
  });
});
