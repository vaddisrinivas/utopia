// @vitest-environment jsdom
// ADR 0091: components and layouts from packages/kit, `when`, layout tokens, container `onPress`, and theme tokens for sizes.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "react-native";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "../src/a2ui";
import { A2uiSurface, type RendererCatalog } from "../src/renderer/Surface";
import { basicRendererCatalog } from "../src/renderer/basicCatalog";
import { shows, withMotion } from "../src/renderer/animate";
import { defineComponent, components, layouts, renderers } from "../packages/kit";
import { theme } from "../src/renderer/theme";
import tokens from "../packages/spec/v2/theme.tokens.json";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));

afterEach(cleanup);
defineComponent({ name: "Hello", doc: "says hello", props: { type: "object", properties: { who: { type: "string" } } }, render: ({ def }) => <Text>{`hello ${def.who}`}</Text> });

function mount(components: unknown[], extra = true) {
  const processor = new MessageProcessor({ catalogs: [{ ...basicCatalogSpec, components: new Set([...basicCatalogSpec.components, "Hello"]) }] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
  const onAction = vi.fn();
  const catalog: RendererCatalog = { id: BASIC_CATALOG_ID, components: Object.fromEntries(Object.entries(extra ? { ...basicRendererCatalog.components, ...renderers() } : basicRendererCatalog.components).map(([k, r]) => [k, withMotion(r)])) };
  render(<A2uiSurface processor={processor} surfaceId="s" catalogs={[catalog]} onAction={onAction} />);
  return onAction;
}

describe("extension registry", () => {
  it("a registered component renders and its schema is on the entry", () => {
    mount([{ id: "root", component: "Hello", who: "kit" }]);
    expect(screen.getByText("hello kit")).toBeTruthy();
    expect(components.Hello.props.properties.who).toEqual({ type: "string" });
  });
  it("an unknown name renders nothing and does not throw", () => {
    expect(() => mount([{ id: "root", component: "Nope" }])).not.toThrow();
    expect(screen.queryByText(/hello/)).toBeNull();
  });
  it("the add/edit form is registered from packages/kit, not core", () => {
    expect(layouts.map((l) => l.name)).toContain("form");
  });
});

describe("generic props", () => {
  it("`when` hides by width and platform; `only` still works", () => {
    expect(shows({ when: { minWidth: 600 } }, 400)).toBe(false);
    expect(shows({ when: { minWidth: 600 } }, 800)).toBe(true);
    expect(shows({ when: { maxWidth: 599 } }, 800)).toBe(false);
    expect(shows({ when: { platform: ["ios"] } }, 800)).toBe(false);
    expect(shows({ only: "phone" }, 800)).toBe(false);
    expect(shows({}, 800)).toBe(true);
  });
  it("onPress on a container runs its action", () => {
    const onAction = mount([{ id: "root", component: "Column", children: ["t"], onPress: { event: { name: "open" } } }, { id: "t", component: "Text", text: "tile" }]);
    fireEvent.click(screen.getByText("tile"));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0].action.name).toBe("open");
  });
});

describe("theme tokens", () => {
  it("embed cell and form width come from theme.tokens.json", () => {
    const sp = tokens.space as unknown as Record<string, { $value: { value: number } }>;
    expect(theme.page.cell).toBe(sp.cell.$value.value);
    expect(theme.page.form).toBe(sp.form.$value.value);
  });
});

describe("kit component definitions (one definition)", () => {
  it("a *.component.json is read by the generator's reader and its props are JSON Schema", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const { kitMetas } = await import("../packages/kit/pure");
    const dir = mkdtempSync(join(tmpdir(), "kit-"));
    writeFileSync(join(dir, "Hello.component.json"), JSON.stringify({ name: "Hello", doc: "Says hello.", props: { type: "object", properties: { who: { type: "string" } } } }));
    expect(kitMetas(dir).map((m) => m.name)).toEqual(["Hello"]);
    writeFileSync(join(dir, "Bad.component.json"), JSON.stringify({ name: "Other", doc: "x", props: { type: "object", properties: {} } }));
    expect(() => kitMetas(dir)).toThrow(/Bad.component.json/);
  });
  it("every definition in packages/kit/components is registered with the same props", async () => {
    const { kitMetas } = await import("../packages/kit/pure");
    for (const m of kitMetas()) expect(components[m.name]?.props, m.name).toEqual(m.props);
  });
});

describe("theme pack overrides a size token", () => {
  it("space.cell of an installed pack changes the embed cell and form width", async () => {
    const store: Record<string, string> = { "utopia:themePacks": JSON.stringify({ roomy: { name: "Roomy", space: { cell: 128, form: 800 } } }), "utopia:themePack": "roomy" };
    vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: () => undefined, removeItem: () => undefined });
    vi.resetModules();
    const t = await import("../src/renderer/theme");
    expect(t.theme.page.cell).toBe(128);
    expect(t.theme.page.form).toBe(800);
    expect(t.themePackProblems({ id: "x", name: "x", space: { cell: 5 } }).join()).toMatch(/space/);
    vi.unstubAllGlobals();
  });
});
