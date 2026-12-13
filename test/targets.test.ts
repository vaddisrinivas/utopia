// @vitest-environment jsdom
// Building-block manifests (src/capabilities/<name>/manifest.ts) and `utopia.targets`: the lists the generator builds, where an app works (worked out, then overridden),
// Discover's badge and filter, the note on this device, the nav row, and a list row that looks up a name by id.
import { compile } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Listing } from "../src/utopia/device";
import type { UtopiaPackage } from "../src/utopia/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));

const screen = (...components: object[]) => ({ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Column", children: components.map((_, i) => `c${i}`) }, ...components.map((c, i) => ({ ...c, id: `c${i}` }))] } });
const pkg = (id: string, components: object[] = [], utopia: object = {}) => ({ name: id, description: `About ${id}`, utopia: { v: 1, id, ...utopia }, messages: [screen(...components)] }) as unknown as UtopiaPackage;
const ar = { component: "ARScene", nodes: [] };
const game = (...from: string[]) => ({ component: "Game", game: { input: from.map((f) => ({ from: f, to: "x" })) } });

describe("capability manifests and the generator", () => {
  it("feeds every list the shell used to edit by hand", async () => {
    const { PERMISSIONS, SCREEN, KIT_COMPONENTS } = await import("../packages/spec/src/format");
    const { CAP_BUILD, CAP_NAME, CAP_PROMPT, CANVAS, capGate } = await import("../src/capabilities");
    const { NAME } = await import("../src/utopia/perms");
    const { WHY } = await import("../src/utopia/why");
    const { NATIVES } = await import("../src/profile");
    const { SYSTEM } = await import("../src/utopia/prompt");
    expect(PERMISSIONS.at(-1)).toBe("ar");
    expect(SCREEN).toContain("arStart");
    expect(KIT_COMPONENTS).toEqual(expect.arrayContaining(["Game", "ARScene", "Scene3D"]));
    expect(CANVAS).toEqual(["Game", "ARScene", "Scene3D", "Plot3D", "Thumb3D"]);
    expect(NAME.ar).toBe(CAP_NAME.ar);
    expect(WHY.ar).toBe("Camera for augmented reality");
    expect(NATIVES.ar).toMatchObject({ perm: "ar", stub: ["@reactvision/react-viro"] });
    expect(CAP_BUILD.ar.plugins).toContain("./plugins/ar.js");
    expect(SYSTEM).toContain(CAP_PROMPT);
    expect(SYSTEM).toContain("Permissions: ai,");
    expect(SYSTEM).toMatch(/background, ar\. Declare/);
    expect(capGate({ hosts: [] }, "arStart", { models: ["https://evil.test/a.glb"] })).toMatch(/not in its hosts/);
    expect(capGate({ hosts: [] }, "fetch", {})).toBeNull();
  });

  it("checks a block's own component and the permission it needs, from its manifest", async () => {
    const { check } = await import("../src/utopia/package");
    const bad = pkg("g", [{ component: "Game", game: { rules: 5 } }]);
    expect(check(bad).some((m) => /surface home component c0: game /.test(m))).toBe(true);
    const noPerm = check(pkg("a", [ar], { permissions: [] }));
    expect(noPerm.some((m) => /needs permission "ar"/.test(m))).toBe(true);
  });
});

describe("targets: worked out from the blocks, set by the app", () => {
  it("is everywhere for an app with no special block, and phone and tablet for AR", async () => {
    const { derive, label } = await import("../src/utopia/targets");
    const plain = derive(pkg("p", [{ component: "Text", text: "x" }]));
    expect(plain).toEqual({ devices: ["phone", "tablet", "desktop", "web"], input: ["touch"], orientation: "any", bestOn: [] });
    expect(label(plain)).toBe("Works everywhere");
    const a = derive(pkg("a", [ar]));
    expect(a.devices).toEqual(["phone", "tablet"]);
    expect(label(a)).toBe("Works on phone and tablet");
  });

  it("prefers phone and tablet for tilt, desktop and web for a gamepad, and nothing for touch or keys", async () => {
    const { derive, label } = await import("../src/utopia/targets");
    const tilt = derive(pkg("t", [game("tilt:x", "tap")]));
    expect(tilt).toMatchObject({ input: ["tilt", "touch"], bestOn: ["phone", "tablet"], devices: ["phone", "tablet", "desktop", "web"] });
    expect(label(tilt)).toBe("Best on phone and tablet");
    expect(derive(pkg("k", [game("key:ArrowLeft", "tap")])).bestOn).toEqual([]);
    const pad = derive(pkg("pad", [game("pad:button:0")]));
    expect(pad).toMatchObject({ input: ["gamepad"], bestOn: ["desktop", "web"] });
    expect(derive(pkg("both", [game("tilt:x", "pad:axis:0")])).bestOn).toEqual([]); // they disagree: no shared preference, so none
  });

  it("lets what the app sets win, field by field", async () => {
    const { targetsOf, label } = await import("../src/utopia/targets");
    const t = targetsOf(pkg("a", [ar], { targets: { devices: ["phone"], orientation: "portrait" } }));
    expect(t).toMatchObject({ devices: ["phone"], orientation: "portrait", input: ["touch"] });
    expect(label(targetsOf(pkg("w", [game("tilt:x")], { targets: { bestOn: ["desktop"] } })))).toBe("Best on desktop");
    expect(targetsOf({ name: "x", description: "", utopia: { v: 1, id: "x", targets: { devices: ["headset"] } } } as unknown as UtopiaPackage).devices).toEqual(["headset"]); // a listing has no screens
  });

  it("is a lint problem for an unknown device, input, orientation or key, and never blocks", async () => {
    const { targetProblems } = await import("../packages/spec/src/format");
    expect(targetProblems({ devices: ["phone"], input: ["tilt"], orientation: "any", bestOn: ["web"] })).toEqual([]);
    expect(targetProblems({ devices: ["fridge"], orientation: "sideways", tv: 1 }).length).toBe(3);
    expect(targetProblems([])[0]).toMatch(/must be an object/);
  });

  it("says plainly what won't work on this device", async () => {
    const { wontWork, hereDevices } = await import("../src/utopia/targets");
    const a = pkg("a", [ar]);
    expect(wontWork(a, hereDevices("phone"))).toEqual([]);
    expect(wontWork(a, hereDevices("web"))[0]).toMatch(/AR needs a phone or tablet/);
    expect(wontWork(pkg("t", [game("tilt:x")]), hereDevices("web"))).toEqual(["Tilt controls need a phone or tablet"]);
    expect(wontWork(pkg("m", [], { targets: { devices: ["phone"] } }), hereDevices("web"))[0]).toMatch(/Made for phone/);
    expect(wontWork(pkg("p", []), hereDevices("web"))).toEqual([]);
  });
});

// Discover browses the curated thirty (ADR 0027), so the three fixtures take curated ids.
describe("Discover shows where an app works", () => {
  const entry = (id: string, targets?: object) => ({ name: id, description: `About ${id}`, utopia: { v: 1, id, category: "Fun", score: 50, ...(targets ? { targets } : {}) }, url: `apps/${id}.utopia.json` }) as unknown as Listing;
  const INDEX = [entry("notes"), entry("my-day", { devices: ["phone", "tablet"] }), entry("habits", { input: ["gamepad"], bestOn: ["desktop", "web"] })];
  vi.doMock("../src/utopia/bundled", () => ({ catalog: async () => INDEX }));

  it("badges each row, and the filter keeps what works on this device (the web here)", async () => {
    const { discover } = await import("../src/shell/sys/discover");
    const { common } = await import("../src/shell/sys/kit");
    const { parsePackage } = await import("../src/utopia/package");
    const { AppRuntime } = await import("../src/utopia/runtime");
    await discover.warm?.();
    const rt = new AppRuntime(parsePackage(discover.app, true), undefined, { sys: () => ({ ...common(), discover: discover.state?.() as never }), native: async () => null });
    const ids = () => (rt.data.found as { id: string }[]).map((r) => r.id).sort();
    const fit = Object.fromEntries((rt.data.found as { id: string; fit: string }[]).map((r) => [r.id, r.fit]));
    expect(fit).toEqual({ notes: "Works everywhere", "my-day": "Works on phone and tablet", habits: "Best on desktop and web" });
    expect(ids()).toEqual(["habits", "my-day", "notes"]);
    rt.processor.setData("home", "/fit", "✓");
    expect(ids()).toEqual(["habits", "notes"]);
    expect((rt.data.$sys as { discover: { fits: { label: string }[] } }).discover.fits.map((f) => f.label)).toEqual(["Any device", "Works on this device"]);
  });
});

describe("the nav row and name lookups", () => {
  const React = require("react") as typeof import("react");
  const mountU = async (components: object[], data: Record<string, unknown>) => {
    const { cleanup, render, screen } = await import("@testing-library/react");
    const { A2uiSurface } = await import("../src/renderer/Surface");
    const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
    const { MessageProcessor } = await import("../src/a2ui");
    const { CATALOG_ID, utopiaCatalogSpec } = await import("../src/utopia/package");
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: data } }]);
    const view = render(React.createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction: vi.fn() }));
    return { screen, cleanup, ...view };
  };
  const wrapOf = (el: HTMLElement) => { for (let e: HTMLElement | null = el; e; e = e.parentElement) if (getComputedStyle(e).flexWrap === "wrap") return true; return false; };

  it("wraps a row of buttons (a tab or nav row) so every tab shows, on a narrow screen too", async () => {
    const tabs = [{ id: "root", component: "List", direction: "horizontal", children: { componentId: "b", path: "/nav" } }, { id: "b", component: "Button", child: "t", action: { event: { name: "go" } } }, { id: "t", component: "Text", text: { "@path": "label" } }];
    const m = await mountU(tabs, { nav: ["Money", "Chores", "Meals", "Pantry", "Shopping", "Things", "Calendar"].map((label) => ({ label })) });
    expect(m.screen.getByText("Shopping")).toBeTruthy();
    m.cleanup();
    const cards = [{ id: "root", component: "List", direction: "horizontal", children: { componentId: "c", path: "/nav" } }, { id: "c", component: "Card", child: "t" }, { id: "t", component: "Text", text: { "@path": "label" } }];
    const n = await mountU(cards, { nav: [{ label: "One" }, { label: "Two" }] });
    expect(wrapOf(n.screen.getByText("One"))).toBe(false); // a row of cards scrolls sideways as before
    n.cleanup();
    const tabbar = await mountU([{ id: "root", component: "Tabs", tabs: [{ title: "Alpha", child: "x" }, { title: "Beta", child: "x" }] }, { id: "x", component: "Text", text: "hi" }], {});
    expect(wrapOf(tabbar.screen.getByText("Alpha"))).toBe(true);
    tabbar.cleanup();
  });

  it("looks up a name by id in a list row with the existing filter, pluck and first (no new function needed)", async () => {
    const who = { "@call": "first", args: { value: { "@call": "pluck", args: { list: { "@call": "filter", args: { list: { "@path": "/members" }, where: { id: { "@path": "who" } } } }, field: "name" } } } };
    const rows = [{ id: "root", component: "List", children: { componentId: "r", path: "/chores" } }, { id: "r", component: "Text", text: { "@call": "concat", args: { values: ["Turn: ", who] } } }];
    const m = await mountU(rows, { members: [{ id: "m1", name: "Asha" }, { id: "m2", name: "Dev" }], chores: [{ id: "c1", who: "m2" }] });
    expect(m.screen.getByText("Turn: Dev")).toBeTruthy();
    m.cleanup();
    const raw = JSON.stringify(compile(JSON.parse(readFileSync("apps/household-os.utopia.json", "utf8")))); // formatting aside
    expect(raw).toContain('"mem":{"params":["id","f"]'); // Household's chore row reads the member's name through its own function, with the same filter, pluck and first, not "m1"
    expect(raw).not.toContain("Turn: ${formatString");
  });
});
