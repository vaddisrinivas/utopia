// @vitest-environment jsdom
// The core-2k review's fixes, one test each: plain text for other apps' names in system apps, screen state that doesn't
// outlive a visit, real /$sys path checks, the reserved "utopia" id, and the features the old React screens had.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
const { SYSTEM } = await import("../src/shell/sys");
const { common } = await import("../src/shell/sys/kit");
const { check, parsePackage } = await import("../src/utopia/package");
const { AppRuntime } = await import("../src/utopia/runtime");
const { AppView } = await import("../src/renderer/AppView");
const { PlainText } = await import("../src/renderer/basicCatalog");
const { LISTING, library } = await import("../src/utopia/device");
const { listen } = await import("../src/shell/undo");
const { lockedApp } = await import("../src/utopia/lock");
const { readFileSync } = await import("node:fs");

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const app = (components: unknown[], extra: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({
  name: "T", description: "", utopia: { v: 1, id: "t", ...extra },
  messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: data, components } }],
});
/** A system app's runtime on live state, as SysApp builds it (its ops run straight through). */
const run = (id: keyof typeof SYSTEM, params?: Record<string, string>, fresh = true) => {
  const sys = SYSTEM[id];
  if (fresh) sys.reset?.();
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, {
    toast: () => undefined,
    sys: () => ({ ...common(), [id]: (sys.state?.(params) ?? {}) as never }),
    native: async (kind, args) => { try { return await sys.ops![kind.split(".")[2]]((args ?? {}) as never, params); } finally { rt.relink(); } },
  });
  return rt;
};
const fire = (rt: InstanceType<typeof AppRuntime>, name: string, context: Record<string, unknown> = {}) =>
  rt.onAction({ version: "1.0", action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);

describe("1: data shown by a system app is plain text", () => {
  const html = (text: string, plain: boolean, more: Record<string, unknown> = {}) => {
    const rt = new AppRuntime(parsePackage(app([{ id: "root", component: "Text", text: { "@path": "/n" }, ...more }], {}, { n: text })), undefined, {});
    return render(<PlainText.Provider value={plain}><AppView runtime={rt} /></PlainText.Provider>).container;
  };
  it("a markdown link in an app's name is never a link", () => {
    const c = html("[Update required](https://evil.example)", true);
    expect(c.querySelector("a")).toBeNull();
    expect(c.innerHTML).not.toContain('href="https://evil.example"');
    expect(c.textContent).toContain("[Update required](https://evil.example)");
  });
  it("names with _ * # are shown as written", () => {
    for (const n of ["snake_case_app", "*star* app", "# hash app", "a__b__c"]) expect(html(n, true).textContent).toBe(n);
  });
  it("markdown: true still renders markdown there (the system apps' own headings)", () => {
    expect(html("**Grid size**", true, { markdown: true }).textContent).toBe("Grid size");
  });
  it("ordinary apps keep auto-markdown, and markdown: false turns it off", () => {
    expect(html("**bold**", false).textContent).toBe("bold");
    expect(html("**bold**", false, { markdown: false }).textContent).toBe("**bold**");
  });
  it("a source's listing that points at its file must still have a proper name, description and id", () => {
    const ok = { url: "https://x.example/a.json", name: "A", description: "d", utopia: { id: "a" } };
    expect(LISTING.safeParse(ok).success).toBe(true);
    for (const bad of [{ ...ok, name: { "@path": "/x" } }, { ...ok, name: "" }, { ...ok, description: 5 }, { ...ok, utopia: { id: "Bad Id" } }, { ...ok, url: "nope" }, { ...ok, name: "x".repeat(201) }])
      expect(LISTING.safeParse(bad).success, JSON.stringify(bad).slice(0, 60)).toBe(false);
  });
});

describe("2: a visit's screen state doesn't outlive it", () => {
  it("every system app with module state can forget it", () => {
    for (const id of ["apps", "privacy", "backup", "import", "find", "discover", "connections", "ai"]) expect(SYSTEM[id].reset, id).toBeTypeOf("function");
  });
  it("a pending confirm in Apps is gone on the next visit", async () => {
    library.install(parsePackage(app([{ id: "root", component: "Text", text: "x" }])));
    const clean = JSON.stringify(run("apps").data.$sys);
    let rt = run("apps", undefined, false);
    await fire(rt, "ask", { id: "t", kind: "remove" });
    expect(JSON.stringify(rt.data.$sys)).not.toBe(clean); // the confirm shows
    rt = run("apps"); // a new visit (SysApp calls reset on mount and unmount)
    expect(JSON.stringify(rt.data.$sys)).toBe(clean);
  });
  it("Find builds its index afresh each visit, without a locked app", () => {
    library.install(parsePackage(app([{ id: "root", component: "Text", text: "x" }], { types: {} }, { notes: [{ id: "1", title: "secret" }] })));
    library.grant("t");
    library.save("t", { notes: [{ id: "1", title: "secret" }] });
    localStorage.setItem("utopia:locks", JSON.stringify({ t: {} }));
    expect((SYSTEM.find.state!({ q: "secret" }) as { groups: unknown[] }).groups).toEqual([]);
  });
});

describe("4: /$sys is checked by path, and an app's own $sys key is its data", () => {
  it("refuses /$sys in a template and as an op target; allows the words in plain text", () => {
    expect(check(app([{ id: "root", component: "Text", text: { "@call": "formatString", "args": { value: "${/$sys/apps}" } } }])).join()).toMatch(/\/\$sys is only/);
    expect(check(app([{ id: "root", component: "Text", text: "x" }], { actions: { a: [{ add: "/$sys/list", value: 1 }] } })).join()).toMatch(/\$sys/);
    expect(check(app([{ id: "root", component: "Text", text: "Paths like /$sys are Utopia's own" }]))).toEqual([]);
  });
  it("persist keeps an ordinary app's top-level $sys key; a system app's view is never saved", async () => {
    const saved: unknown[] = [];
    const rt = new AppRuntime(parsePackage(app([{ id: "root", component: "Button", child: "t", action: { event: { name: "bump" } } }, { id: "t", component: "Text", text: "go" }], { actions: { bump: [{ set: "/n", to: 1 }] } }, { $sys: "mine", n: 0 })), undefined, { save: (d) => void saved.push(d) });
    await fire(rt, "bump");
    expect(saved.at(-1)).toMatchObject({ $sys: "mine", n: 1 });
    const sys = run("help");
    const got: unknown[] = [];
    (sys as unknown as { host: { save: (d: unknown) => void } }).host.save = (d) => void got.push(d);
    (sys as unknown as { persist: () => void }).persist();
    expect(got.at(-1)).not.toHaveProperty("$sys");
  });
});

describe("5: the id \"utopia\" is Utopia's own", () => {
  it("no package may use it, so nothing installed, imported, synced or restored shares the system apps' identity", () => {
    expect(check(app([{ id: "root", component: "Text", text: "x" }], { id: "utopia" })).join()).toMatch(/id "utopia" is Utopia's own/);
    expect(() => parsePackage(app([{ id: "root", component: "Text", text: "x" }], { id: "utopia" }))).toThrow(/Utopia's own/);
  });
});

describe("3: what the old screens did", () => {
  const ids = (v: unknown): string => JSON.stringify(v);
  it("Lock: the picker starts on the app shown now; the code field is digits only with the old placeholder", () => {
    library.install(parsePackage(app([{ id: "root", component: "Text", text: "x" }])));
    localStorage.setItem("utopia:oneApp", "t");
    const s = ids(SYSTEM.lock.app);
    expect((SYSTEM.lock.app as { messages: { createSurface: { dataModel: { pick: string } } }[] }).messages[0].createSurface.dataModel.pick).toBe(lockedApp() ?? "");
    expect(s).toContain("New exit code (empty keeps yours)");
    expect(s).toMatch(/"id":"pin","component":"TextField","variant":"pin"/);
    expect(s).toMatch(/"id":"pickBtn","component":"Button","variant":\{"@call":"if"/);
  });
  it("Solo: the picker starts on the current app, and Show as is refused for it", () => {
    const s = ids(SYSTEM.solo.app);
    expect(s).toMatch(/"id":"pickBtn","component":"Button","variant":\{"@call":"if"/);
    expect(s).toContain("Utopia already shows as this app");
  });
  it("History: the pin's refusal stays on screen as a banner", async () => {
    const rt = run("history", { id: "nope" });
    await fire(rt, "restore", { at: 1, app: true });
    expect(ids(rt.data.error)).toMatch(/msg/);
    expect(ids(SYSTEM.history.app)).toContain('"componentId":"banner","path":"/error"');
  });
  it("Storage: a failed Drime sign-in keeps the token typed; only a connect clears the WebDAV field", async () => {
    const sys = SYSTEM.storage; // its own ops sign in over the network: here they fail, or connect, on cue
    let ok = false;
    const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => ({ ...common(), storage: sys.state!() as never }), native: async () => ({ ok, text: ok ? "✓" : "✗ no" }) });
    rt.data.token = "tok"; rt.data.dav = "https://dav.example";
    await fire(rt, "drime");
    expect(rt.data.signed).toMatchObject({ ok: false });
    expect([rt.data.token, rt.data.dav]).toEqual(["tok", "https://dav.example"]);
    await fire(rt, "drive");
    expect(rt.data.dav).toBe("https://dav.example");
    ok = true;
    await fire(rt, "drive");
    expect(rt.data.dav).toBe("");
    rt.data.token = "tok";
    await fire(rt, "drime");
    expect(rt.data.token).toBe("");
  });
  it("restore, import, solo stop and relay sync tell the other screens Utopia changed", async () => {
    const heard = vi.fn(), off = listen(heard);
    await SYSTEM.solo.ops!.stop({} as never);
    expect(heard).toHaveBeenCalled();
    off();
    for (const f of ["backup", "import", "storage"]) expect(readFileSync(`src/shell/sys/${f}.ts`, "utf8"), f).toMatch(/tell\(\);/);
  });
  it("Discover: a new search goes back to All; the search and category survive an app got elsewhere", async () => {
    const rt = run("discover");
    rt.data.cat = "Games";
    rt.data.q = "chess";
    await fire(rt, "typed");
    expect(rt.data.cat).toBe("All");
    rt.data.cat = "Games";
    rt.data.q = "chess set";
    await fire(rt, "typed");
    expect(rt.data.cat).toBe("Games"); // still typing: the category picked stays
  });
  it("Home and Appearance: swatches say which is in use to screen readers", () => {
    expect(ids(SYSTEM.home.app)).toMatch(/"label":"No background","checked"/);
    expect(ids(SYSTEM.home.app)).toMatch(/"Colour \$\{v\}"\}\},"checked"/);
    expect(ids(SYSTEM.appearance.app)).toMatch(/"checked":\{"@path":"on"\}/);
    expect(ids(SYSTEM.appearance.state!())).toMatch(/"on":true/);
  });
  it("Features: a failed test reads red", () => {
    expect(ids(SYSTEM.features.app)).toMatch(/"id":"lineText".*"color":\{"@path":"tone"\}/);
  });
  it("the a11y checked state reaches the DOM as a radio", () => {
    const rt = new AppRuntime(parsePackage(app([{ id: "root", component: "Button", child: "t", "@accessibility": { label: "Red", checked: true }, action: { event: { name: "x" } } }, { id: "t", component: "Text", text: "R" }], { actions: { x: [] } })), undefined, {});
    const c = render(<AppView runtime={rt} />).container;
    expect(c.querySelector('[role="radio"][aria-checked="true"]')).not.toBeNull();
  });
});
