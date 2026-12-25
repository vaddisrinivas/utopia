// @vitest-environment jsdom
// ADR 0129: `Embed {app}` draws another app's data only where this app may read it (`uses` or `reads`, the other app's `shares`, your yes).
import { act, cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { library } = await import("@utopia/device/device");
const { links } = await import("@utopia/runtime/perms");
const { custom, grants } = await import("@utopia/device/widgets");
const { parseV1 } = await import("./support/v1");

const make = (id: string, name: string, more: object, components: unknown[], model: object = {}) => parseV1({
  name, description: id, utopia: { v: 1, id, ...more },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: model, components } }],
});
const text = (path: string) => ({ id: path, component: "Text", text: { "@path": `/${path}` } });
const source = make("diary", "Diary", { shares: ["entry"] }, [{ id: "root", component: "Column", children: ["entry", "other"] }, text("entry"), text("other")], { entry: "", other: "" });
const embed = (app: unknown) => ({ id: "e", component: "Embed", app });
const host = (id: string, more: object, app: unknown = "diary", model: object = {}) => make(id, id, more, [{ id: "root", component: "Column", children: ["e"] }, embed(app)], model);
const show = (pkg: ReturnType<typeof host>) => render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
const add = (pkg: ReturnType<typeof host>, yes = true) => (library.install(pkg), yes ? library.grant(pkg.utopia.id) : library.revoke(pkg.utopia.id), pkg);
const addSource = () => { library.install(source); library.save("diary", { entry: "SHARED-ROW", other: "PRIVATE-ROW" }); };
const uses = { uses: ["diary/entry"] };
const SHUT = "board isn't allowed to show Diary";

beforeEach(() => localStorage.clear());

describe("Embed of another app needs the permission to read it", () => {
  it("shows one sentence, a way to the permission page and nothing of the other app without it", () => {
    addSource();
    for (const [more, yes, app, model] of [[{}, true, "diary", {}], [uses, false, "diary", {}], [{}, true, { "@path": "/which" }, { which: "diary" }]] as const) {
      show(add(host("board", more, app, model), yes));
      expect(screen.getByRole("button", { name: SHUT })).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/SHARED-ROW|PRIVATE-ROW/);
      cleanup();
    }
  });
  it("with it, draws only what the other app shares; taking it away while on screen clears it", () => {
    addSource();
    show(add(host("board", uses)));
    expect(screen.getByText("SHARED-ROW")).toBeTruthy();
    expect(document.body.textContent).not.toContain("PRIVATE-ROW");
    act(() => links.set("board", "diary/entry", false));
    expect(screen.queryByText("SHARED-ROW")).toBeNull();
    expect(screen.getByText(SHUT)).toBeTruthy();
    act(() => links.set("board", "diary/entry", true));
    act(() => library.revoke("board"));
    expect(screen.queryByText("SHARED-ROW")).toBeNull();
  });
  it("asks each app in a nest for its own permission", () => {
    addSource();
    add(make("middle", "Middle", { shares: ["x"] }, [{ id: "root", component: "Column", children: ["e"] }, embed("diary")], { x: 1 }));
    show(add(host("board", { uses: ["middle/x"] }, "middle")));
    expect(screen.getByText("Middle isn't allowed to show Diary")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/SHARED-ROW|PRIVATE-ROW/);
  });
  it("works for an app installed after the permission was given", () => {
    show(add(host("board", uses)));
    expect(screen.getByText("Install diary to see this")).toBeTruthy();
    act(() => void addSource());
    expect(screen.getByText("SHARED-ROW")).toBeTruthy();
  });
  it("shows your own widget that reads other apps on system screens only, by id or as a draft", () => {
    addSource();
    const def = { id: "mine", title: "Mine", sizes: ["m"], sources: [{ app: "diary", paths: ["/entry"] }], components: [{ id: "root", component: "Text", text: { "@path": "/diary/entry" } }] };
    grants.set("mine", "diary", true);
    custom.save(def);
    for (const e of [{ widget: "mine", app: "yours" }, { draft: JSON.stringify({ ...def, shareable: true }) }]) {
      const at = (id: string) => make(id, id, {}, [{ id: "root", component: "Column", children: ["e"] }, { id: "e", component: "Embed", ...e }]); // system apps are built in, never installed
      show(at("board"));
      expect(document.body.textContent).not.toContain("SHARED-ROW");
      cleanup();
      show(at("sys-board"));
      expect(screen.getByText("SHARED-ROW")).toBeTruthy();
      cleanup();
      library.install(at("sys-board"), "", false, true); // an app kept from 2.8.7 under such an id is no system screen
      show(at("sys-board"));
      expect(document.body.textContent).not.toContain("SHARED-ROW");
      cleanup();
      library.remove("sys-board");
    }
  });
  it("draws nothing of a locked app", () => {
    addSource();
    add(host("board", uses));
    library.save("diary", { $locked: true } as never);
    show(host("board", uses));
    expect(screen.getByText("Diary is locked")).toBeTruthy();
    expect(document.body.textContent).not.toContain("SHARED-ROW");
  });
});
