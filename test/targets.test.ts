// @vitest-environment jsdom
// Building-block manifests (packages/capabilities/<name>/manifest.ts) and `utopia.targets`: the lists the generator builds, where an app works (worked out, then overridden),
// Discover's badge and filter, the note on this device, the nav row, and a list row that looks up a name by id.
import { compile } from "../scripts/lib/catalog";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Listing } from "../packages/device/device";
import type { UtopiaPackage } from "../packages/runtime/package";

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
    const { CAP_BUILD, CAP_NAME, CAP_PROMPT, CANVAS, capGate } = await import("../packages/capabilities");
    const { NAME } = await import("../packages/runtime/perms");
    const { WHY } = await import("../packages/runtime/why");
    const { NATIVES } = await import("../src/profile");
    const { SYSTEM } = await import("../packages/ai/prompt");
    expect(PERMISSIONS).toEqual(expect.arrayContaining(["ar", "rtc"])); // every capability manifest feeds the list (2.8 K11 appended rtc after ar)
    expect(SCREEN).toContain("arStart");
    expect(KIT_COMPONENTS).toEqual(expect.arrayContaining(["Game", "ARScene", "Scene3D"]));
    expect(CANVAS).toEqual(["Game", "ARScene", "Scene3D", "Plot3D", "Thumb3D"]);
    expect(NAME.ar).toBe(CAP_NAME.ar);
    expect(WHY.ar).toBe("Camera for augmented reality");
    expect(NATIVES.ar).toBeUndefined();
    expect(CAP_BUILD.ar).toBeUndefined();
    expect(SYSTEM).toContain(CAP_PROMPT);
    expect(SYSTEM).toContain("Permissions: ai,");
    expect(SYSTEM).toMatch(/background, ar, rtc\. Declare/);
    expect(capGate({ hosts: [] }, "arStart", { models: ["https://evil.test/a.glb"] })).toMatch(/not in its hosts/);
    expect(capGate({ hosts: [] }, "fetch", {})).toBeNull();
  });

  it("checks a block's own component and the permission it needs, from its manifest", async () => {
    const { checkV1: check } = await import("./support/v1");
    const bad = pkg("g", [{ component: "Game", game: { rules: 5 } }]);
    expect(check(bad).some((m) => /surface home component c0: game /.test(m))).toBe(true);
    const noPerm = check(pkg("a", [ar], { permissions: [] }));
    expect(noPerm.some((m) => /needs permission "ar"/.test(m))).toBe(true);
  });
});

describe("targets: worked out from the blocks, set by the app", () => {
  it("is everywhere for an app with no special block, and phone and tablet for AR", async () => {
    const { derive, label } = await import("../packages/device/targets");
    const plain = derive(pkg("p", [{ component: "Text", text: "x" }]));
    expect(plain).toEqual({ devices: ["phone", "tablet", "desktop", "web"], input: ["touch"], orientation: "any", bestOn: [] });
    expect(label(plain)).toBe("Works everywhere");
    const a = derive(pkg("a", [ar]));
    expect(a.devices).toEqual(["phone", "tablet", "desktop", "web", "headset"]); // WebXR on headsets and web, Quick Look and Scene Viewer on phones
    expect(label(a)).toBe("Works everywhere");
  });

  it("prefers phone and tablet for tilt, desktop and web for a gamepad, and nothing for touch or keys", async () => {
    const { derive, label } = await import("../packages/device/targets");
    const tilt = derive(pkg("t", [game("tilt:x", "tap")]));
    expect(tilt).toMatchObject({ input: ["tilt", "touch"], bestOn: ["phone", "tablet"], devices: ["phone", "tablet", "desktop", "web"] });
    expect(label(tilt)).toBe("Best on phone and tablet");
    expect(derive(pkg("k", [game("key:ArrowLeft", "tap")])).bestOn).toEqual([]);
    const pad = derive(pkg("pad", [game("pad:button:0")]));
    expect(pad).toMatchObject({ input: ["gamepad"], bestOn: ["desktop", "web"] });
    expect(derive(pkg("both", [game("tilt:x", "pad:axis:0")])).bestOn).toEqual([]); // they disagree: no shared preference, so none
  });

  it("lets what the app sets win, field by field", async () => {
    const { targetsOf, label } = await import("../packages/device/targets");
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
    expect(targetProblems({ surfaces: ["screen", "glance"], transport: "turn" })).toEqual([]);
    expect(targetProblems({ surfaces: ["fridge"], transport: "carrier-pigeon" }).length).toBe(2);
  });

  it("says plainly what won't work on this device", async () => {
    const { wontWork, hereDevices: from } = await import("../packages/device/targets");
    const d = (platform: "web" | "ios", w: number, h: number) => ({ id: "k", name: "k", roles: ["screen" as const], surfaces: ["screen" as const], platform, screen: { w, h } });
    const hereDevices = (k: "phone" | "tablet" | "web") => from(k === "web" ? d("web", 1440, 900) : k === "tablet" ? d("ios", 1180, 820) : d("ios", 900, 400));
    const a = pkg("a", [ar]);
    expect(wontWork(a, hereDevices("phone"))).toEqual([]);
    expect(wontWork(a, hereDevices("web"))).toEqual([]);
    expect(wontWork(pkg("a", [ar], { targets: { devices: ["phone"] } }), hereDevices("web"))[0]).toMatch(/Made for phone/);
    expect(wontWork(pkg("t", [game("tilt:x")]), hereDevices("web"))).toEqual(["Tilt controls need a phone or tablet"]);
    expect(wontWork(pkg("m", [], { targets: { devices: ["phone"] } }), hereDevices("web"))[0]).toMatch(/Made for phone/);
    expect(wontWork(pkg("p", []), hereDevices("web"))).toEqual([]);
  });
});

// Discover browses the curated thirty (ADR 0027), so the three fixtures take curated ids.
describe("Discover shows where an app works", () => {
  const entry = (id: string, targets?: object) => ({ name: id, description: `About ${id}`, utopia: { v: 1, id, category: "Fun", score: 50, ...(targets ? { targets } : {}) }, url: `apps/${id}.utopia.json` }) as unknown as Listing;
  const INDEX = [entry("notes"), entry("my-day", { devices: ["phone", "tablet"] }), entry("habits", { input: ["gamepad"], bestOn: ["desktop", "web"] })];
  vi.doMock("../packages/device/bundled", () => ({ catalog: async () => INDEX }));

  it("badges each row, and the filter keeps what works on this device (the web here)", async () => {
    await import("../src/shell/sys/shared"); // nav.go (declared by the Discover app) is a shared capability
    const { discover } = await import("../src/shell/sys/discover");
    const { common } = await import("../src/shell/sys/kit");
    const { parseV1: parsePackage } = await import("./support/v1");
    const { AppRuntime } = await import("../packages/runtime/runtime");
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
    const { CATALOG_ID, utopiaCatalogSpec } = await import("../packages/runtime/package");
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
