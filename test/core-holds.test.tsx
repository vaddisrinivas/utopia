// @vitest-environment jsdom
// ADR 0201: what the frozen core must hold for any app file and any saved data, as no app file can mend it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null })); // as test/setup/app.ts, which a worktree can't load
const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { NOTION_CATALOG_ID } = await import("@utopia/blocks/notionCatalog");
const { library } = await import("@utopia/device/device");
const { setLang } = await import("../src/shell/strings");
const { parseV1 } = await import("./support/v1");

const make = (id: string, more: object, components: unknown[], model: object = {}, catalogId = CATALOG_ID) => parseV1({ name: id, description: id, utopia: { v: 1, id, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId, dataModel: model, components } }] });
const text = (id: string, t: unknown) => ({ id, component: "Text", text: t });
const field = (path: string, more: object = {}) => ({ id: "f", component: "TextField", label: "T", value: { "@path": path }, ...more });
const column = (...children: string[]) => ({ id: "root", component: "Column", children });
const type = (value: string) => fireEvent.change(screen.getByLabelText("T"), { target: { value } });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
/** An app that may read `x` of the app it shows. */
const showing = (id: string, other: string, model: object) => { const p = make(id, { uses: [`${other}/x`], shares: ["x"] }, [column("e", "w"), { id: "e", component: "Embed", app: other }, text("w", `in ${id}`)], model); library.install(p); library.save(id, model as never); library.grant(id); return p; };
/** What the web page in `box` hears back when it asks the app it is in. */
const asks = async (box: HTMLElement, ...ops: object[]) => {
  const ch = new MessageChannel(), got: string[] = [], hello = new MessageEvent("message", { data: { utopiaEmbed: 1 }, ports: [ch.port2] as never });
  ch.port1.onmessage = (e) => got.push(JSON.stringify(e.data));
  Object.defineProperty(hello, "source", { value: box.querySelector("iframe")!.contentWindow });
  window.dispatchEvent(hello);
  ops.forEach((o, i) => ch.port1.postMessage(JSON.stringify({ utopia: 1, id: i + 1, ...o })));
  await vi.waitFor(() => expect(got).toHaveLength(ops.length + 1)); // the page itself comes first
  ch.port1.close();
  return got.join();
};
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

describe("saved data", () => {
  const deep = Array.from({ length: 40 }).reduce<object>((a) => ({ c: [a] }), { end: 1 });
  it.each([["a key of another format", { "@type": "Event" }], ["a key a formula may not name", { constructor: 1 }], ["notes nested 40 deep", deep]])("holds %s: typing in a field keeps every row", (_, odd) => {
    let saved: Record<string, unknown> = {};
    const rows = [{ id: "1", odd }], rt = new AppRuntime(make("notes", {}, [column("f"), field("/t")], { t: "", rows: [] }), { t: "old", rows } as never, { save: (d) => void (saved = d) });
    render(<AppView runtime={rt} />);
    expect((screen.getByLabelText("T") as HTMLInputElement).value).toBe("old");
    type("new");
    expect(saved).toMatchObject({ t: "new", rows });
  });
});

describe("a value of the wrong kind", () => {
  it("in a field's place is not a crash: the field stays, and typing changes nothing", () => {
    const rt = new AppRuntime(make("odd", {}, [column("f"), field("/f/x")], { f: {} }), { f: [] } as never, {});
    expect(rt.processor.setData("home", "/f/x", "a")).toBe(false);
    expect(rt.data.f).toEqual([]);
  });
  it("breaks its own part only, which is drawn again when the value is right", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed: string[] = [];
    const rt = new AppRuntime(make("parts", {}, [column("p", "w"), { id: "p", component: "AppPreview", app: { "@path": "/file" } }, text("w", "still here")], { file: "" }), { file: "{ not json" } as never, { failed: (_, m) => void failed.push(m) });
    render(<AppView runtime={rt} />);
    expect(screen.getByText("still here")).toBeTruthy();
    expect(screen.getByText("This widget can't be shown")).toBeTruthy();
    expect(failed.join()).toMatch(/AppPreview/);
    act(() => void rt.processor.setData("home", "/file", JSON.stringify(make("inner", {}, [column("i"), text("i", "drawn again")]))));
    expect(screen.getByText("drawn again")).toBeTruthy();
    expect(screen.queryByText("This widget can't be shown")).toBeNull();
    await settle();
  });
  it("in a link is told: the tap does not just do nothing", () => {
    const failed: string[] = [], said: string[] = [], open = { functionCall: { "@call": "openUrl", args: { url: { "@path": "/site" } } } };
    const rt = new AppRuntime(make("ctx", {}, [column("b"), { id: "b", component: "Button", child: "t", action: open }, text("t", "Go")], { site: "example.org" }), undefined, { toast: (m) => void said.push(m), failed: (_, m) => void failed.push(m) });
    render(<AppView runtime={rt} />);
    fireEvent.click(screen.getByText("Go"));
    expect(said).toHaveLength(1); expect(failed).toHaveLength(1);
  });
});

describe("an app inside another app", () => {
  it("its web page reads and changes its own data, never the app around it", async () => {
    const inner = make("inner", { shares: ["x"] }, [{ id: "root", component: "Embed", html: "<b>page</b>" }], { x: ["own"] });
    library.install(inner); library.save("inner", { x: ["own"] });
    const outer = showing("outer", "inner", { x: [], secret: "S3" }), rt = new AppRuntime(outer, { x: [], secret: "S3" }, { save: () => undefined });
    const { container } = render(<AppView runtime={rt} />); await settle();
    const got = await asks(container, { op: "get", path: "/secret" }, { op: "get", path: "/x" }, { op: "set", path: "/secret", value: "gone" });
    expect(got).not.toContain("S3"); expect(got).toContain("own"); expect(rt.data.secret).toBe("S3");
  });
  it("a widget's web page is connected to no app at all", async () => {
    const wid = make("wid", { widgets: [{ id: "w", title: "W", sizes: ["m"], shareable: true, components: [{ id: "root", component: "Embed", html: "<b>page</b>" }] }] }, [text("root", "x")]);
    library.install(wid); library.grant("wid");
    const rt = new AppRuntime(make("home", {}, [column("e"), { id: "e", component: "Embed", app: "wid", widget: "w" }], { secret: "S3" }), undefined, {});
    const { container } = render(<AppView runtime={rt} />); await settle();
    const got = await asks(container, { op: "get", path: "/secret" });
    expect(got).not.toContain("S3"); expect(got).toContain("isn't connected");
  });
  it("it writes numbers and dates in the person's language, as the app around it does", async () => {
    const part = make("part", { shares: ["x"] }, [text("root", { "@call": "formatNumber", args: { value: { "@path": "/x" } } })], { x: 0 });
    library.install(part); library.save("part", { x: 1234.5 });
    setLang("de");
    try { const { container } = render(<AppView runtime={new AppRuntime(showing("board", "part", { x: 0 }), { x: 0 }, {})} />); await settle(); expect(container.textContent).toContain("1.234,5"); } finally { setLang(null); }
  });
  it("two apps that show each other stop at once", async () => {
    showing("bb", "aa", { x: [1] });
    const { container } = render(<AppView runtime={new AppRuntime(showing("aa", "bb", { x: [1] }), { x: [1] }, {})} />); await settle();
    expect(container.textContent!.match(/in bb/g)).toHaveLength(1);
    expect(container.textContent).toContain("An app can't embed itself");
  });
});

describe("what an app file may count on", () => {
  it("a control's action reads what the control just wrote", () => {
    const draft = { "@path": "/draft" };
    const rt = new AppRuntime(make("fresh", { actions: { a: [{ set: "/got", to: { "@path": "/$event/v/title" } }] } }, [column("f"), field("/t", { quickAdd: draft, onSubmit: { event: { name: "a", context: { v: draft } } } })], { t: "", draft: { title: "before" }, got: "" }), undefined, {});
    render(<AppView runtime={rt} />);
    type("milk"); fireEvent.keyDown(screen.getByLabelText("T"), { key: "Enter" });
    expect(rt.data).toMatchObject({ draft: { title: "milk" }, got: "milk" });
  });
  it("a dialog open on a row closes with that row: the next one is not in it, a tap away from being deleted too", async () => {
    const rows = ["one", "two", "three"].map((name, i) => ({ id: String(i + 1), name })), del = { event: { name: "del", context: { id: { "@path": "id" } } } };
    const rt = new AppRuntime(make("rows", { actions: { del: [{ remove: "/rows", id: { "@path": "/$event/id" } }] } }, [{ id: "root", component: "Column", children: { componentId: "row", path: "/rows" } }, { id: "row", component: "Modal", trigger: "name", content: "d" }, text("name", { "@path": "name" }), { id: "d", component: "Button", child: "dt", action: del }, text("dt", "Delete")], { rows }), undefined, {});
    render(<AppView runtime={rt} />);
    fireEvent.click(screen.getByText("one"));
    await act(async () => void fireEvent.click(screen.getByText("Delete")));
    expect(rt.data.rows).toHaveLength(2);
    expect(screen.queryByText("Delete")).toBeNull();
  });
  it("every catalogue the check accepts can be opened", () => {
    const rt = new AppRuntime(make("blocks", {}, [column("w"), text("w", "drawn")], {}, NOTION_CATALOG_ID), undefined, {});
    expect(rt.errors).toEqual([]);
    render(<AppView runtime={rt} />);
    expect(screen.getByText("drawn")).toBeTruthy();
  });
});

it("functions that call each other many times over end with an error, not a frozen screen", () => {
  const many = (name: string) => ({ params: ["n"], body: Array.from({ length: 12 }, () => ({ "@call": name, args: { n: 1 } })) });
  const fns = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`f${i}`, i === 7 ? { params: ["n"], body: 1 } : many(`f${i + 1}`)]));
  const rt = new AppRuntime(make("fan", { functions: fns, computed: { "/sum": { "@call": "f0", args: { n: 1 } } } }, [column("w"), text("w", "x")]), undefined, {});
  expect(rt.failures.join()).toMatch(/too many times/);
}, 60_000);

it("a pattern with countless ways to match one text answers at once; every other one answers as the browser does", () => {
  const run = (pattern: string, value: string) => new AppRuntime(make("re", { computed: { "/ok": { "@call": "regex", args: { value, pattern } } } }, [column("w"), text("w", "x")]), undefined, {});
  const says = (p: string, v: string, valid: boolean) => { const rt = run(p, v); expect(rt.failures, p).toEqual([]); expect(rt.data.ok, `${p} on ${v.slice(0, 20)}`).toMatchObject({ valid }); }, long = "a".repeat(40);
  for (const p of ["^(a|a)*$", "^(?:\\w|a)+$", "^(b?a|a)+$", "^(a|b?a)*$", "^(?:a|(?:b?)a)+$"]) { says(p, `${long}!`, false); says(p, long, true); }
  says("^(é|é)+$", `${"é".repeat(40)}!`, false); says("^(\\t|\\s)+$", `${"\t".repeat(40)}!`, false); says("^(a|a){24}$", "a".repeat(25), false);
  for (const [p, v] of [["^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)+$", "TueThu"], ["^(I|V|X|IV|IX)+$", "XIV"], ["^(foo|food|bar)*$", "foodfoo"], ["^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$", "a@example.org"], ["^(\\d{3})-(\\d{4})$", "555-1234"], ["^([01]\\d|2[0-3]):[0-5]\\d$", "09:30"], ["^(-?[1-9]|[|)(])+$", "3|(4)"], ["^(?=.*\\d)(?!.*\\s).{8,}$", "passw0rd"], ["\\bcat\\b", "a cat."], ["^\\u{1F600}?.$", "😀😀"]]) { says(p, v, true); says(p, "?? ??", false); }
  expect(run("(", "x").failures.join()).toMatch(/regular expression/i);
  const page = "a b\n".repeat(1000), x = "x".repeat(4000); // a long note: a plain run of letters goes to the browser's own matcher
  says("[\\s\\S]{1000,}", page, true); says("[\\s\\S]{1000}", page, true); says("^\\w b\\n[ab]?", page, true); says("[\\s\\S]{4001,}", page, false);
  for (const p of [".*(?=.*y)x", ".*(?!.*x)x", ".*.*.*y", "x*x*x*y", `${"(x|x)".repeat(40)}y`, `${"x?".repeat(60)}${"x".repeat(60)}y`]) { const from = performance.now(); run(p, x); expect(performance.now() - from, p).toBeLessThan(1000); } // yes, no or refused: never the browser's
  expect(run("(?-i:a)", "a").failures.join()).toMatch(/dialect/);
});

it("rows with the ids 1 and \"1\" are told apart by their place", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  render(<AppView runtime={new AppRuntime(make("ids", {}, [{ id: "root", component: "Column", children: { componentId: "r", path: "/rows" } }, text("r", { "@path": "t" })], { rows: [{ id: 1, t: "one" }, { id: "1", t: "two" }] }), undefined, {})} />);
  expect(screen.getByText("one")).toBeTruthy(); expect(screen.getByText("two")).toBeTruthy();
  expect(said.mock.calls.filter(([m]) => /same key/.test(String(m)))).toEqual([]);
});

it("a widget that shows itself ends with a word, not a frozen screen", () => {
  const wid = make("ring", { widgets: [{ id: "w", title: "W", sizes: ["m"], shareable: true, components: [{ id: "root", component: "Embed", app: "ring", widget: "w" }] }] }, [text("root", "x")]);
  library.install(wid);
  const { container } = render(<AppView runtime={new AppRuntime(make("out", {}, [column("e"), { id: "e", component: "Embed", app: "ring", widget: "w" }]), undefined, {})} />);
  expect(container.textContent).toContain("An app can't embed itself");
});

it("widgets that each show the next one several times end after a few, not after thousands", () => {
  const chain = (id: string, times: number) => {
    for (let i = 0; i < 12; i++) { const kids = Array.from({ length: times }, (_, k) => `k${k}`); library.install(make(`${id}${i}`, { widgets: [{ id: "w", title: "W", sizes: ["m"], shareable: true, components: [column(...kids), ...kids.map((k) => ({ id: k, component: "Embed", app: `${id}${i + 1}`, widget: "w" }))] }] }, [text("root", "x")])); }
    const { container } = render(<AppView runtime={new AppRuntime(make(`${id}top`, {}, [column("e"), { id: "e", component: "Embed", app: `${id}0`, widget: "w" }]), undefined, {})} />);
    expect(container.textContent).toContain("This widget can't be shown");
    return container.querySelectorAll("[role=group][aria-label=W]").length;
  };
  expect(chain("deep", 2)).toBe(15); // 1, 2, 4 and 8
  expect(chain("wide", 7)).toBe(41); // the outermost and the most there may be in it
});
