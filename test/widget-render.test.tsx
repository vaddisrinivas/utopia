// @vitest-environment jsdom
// `Embed` with a `widget` (ADR 0060, ADR 0079): app X's widget inside another app, in isolation: the embedder sees none of X's data, X's widget must be shareable, a missing app shows an install hint, a tap runs X's action.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "../src/a2ui";

const mem = vi.hoisted(() => {
  const money = (shareable: boolean) => ({ name: "Money", description: "", messages: [], utopia: { id: "money", actions: { pay: [{ op: "toast", message: "paid" }] }, widgets: [{ id: "cash", title: "Cash", sizes: ["s", "m"], shareable, actions: ["pay"], components: [{ id: "root", component: "Column", children: ["b", "p"] }, { id: "b", component: "Stat", label: "Balance", value: { "@path": "/balance" } }, { id: "p", component: "Button", child: "pt", action: { event: { name: "pay", context: {} } } }, { id: "pt", component: "Text", text: "Pay" }] }] } });
  return { apps: {} as Record<string, unknown>, money, run: vi.fn(async () => ({ ok: true, text: "" })) };
});
vi.mock("../packages/device/device", () => ({ library: { get: (id: string) => mem.apps[id], all: () => Object.values(mem.apps), data: (id: string) => (id === "money" ? { balance: 120 } : undefined) } }));
vi.mock("../packages/device/home", () => ({ widget: () => null }));
vi.mock("../packages/runtime/capabilities", () => ({ run: mem.run }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: 400, height: 800, scale: 1, fontScale: 1 }) }));
afterEach(cleanup);

const mount = async (host: string, widget = "cash", app = "money") => {
  const { A2uiSurface } = await import("../src/renderer/Surface");
  const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
  const { WidgetHost, embedRenderer } = await import("../src/renderer/embed");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("../packages/runtime/package");
  const cats: never[] = [];
  const cat = { ...utopiaRendererCatalog, components: { ...utopiaRendererCatalog.components, Embed: embedRenderer(() => cats, utopiaRendererCatalog.components.Embed!) } };
  cats.push(cat as never);
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, dataModel: { balance: 7, secret: "mine" }, components: [{ id: "root", component: "Column", children: ["me", "w"] }, { id: "me", component: "Text", text: { "@path": "/secret" } }, { id: "w", component: "Embed", app, widget, size: "m" }] } }]);
  const view = render(createElement(WidgetHost.Provider, { value: host }, createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [cat as never], onAction: vi.fn() })));
  return { errors, view };
};

describe("Embed widget", () => {
  it("draws X's data in isolation: the embedder's own balance (7) never shows in it, X's (120) does", async () => {
    mem.apps = { money: mem.money(true) };
    const { errors } = await mount("calendar");
    expect(errors).toEqual([]);
    expect(screen.getByText("120")).toBeTruthy();
    expect(screen.queryByText("7")).toBeNull();
    expect(screen.getByText("mine")).toBeTruthy(); // the embedder's own screen is untouched
  });
  it("refuses a widget its app didn't mark shareable, except on Home", async () => {
    mem.apps = { money: mem.money(false) };
    await mount("calendar");
    expect(screen.queryByText("120")).toBeNull();
    cleanup();
    await mount("sys-start");
    expect(screen.getByText("120")).toBeTruthy();
  });
  it("a missing app shows an install hint", async () => {
    mem.apps = {};
    await mount("calendar");
    expect(screen.getByLabelText(/Install money/)).toBeTruthy();
  });
  it("a tap on its action runs X's action through the action engine, caller the embedder", async () => {
    mem.apps = { money: mem.money(true) };
    await mount("calendar");
    fireEvent.click(screen.getByText("Pay"));
    expect(mem.run).toHaveBeenCalledWith(expect.objectContaining({ cap: "money.pay", caller: { kind: "app", id: "calendar" } }));
  });
  it("a custom widget reads another app only after the person allowed it", async () => {
    mem.apps = { money: mem.money(false) };
    const W = await import("../packages/device/widgets");
    const w = W.build({ title: "Cash", id: "cash2", sources: [{ app: "money", paths: ["/balance"] }], layout: "stat" });
    W.grants.set("cash2", "money", true);
    W.custom.save(w);
    W.grants.set("cash2", "money", false);
    await mount("sys-start", "cash2", "yours");
    expect(screen.queryByText("120")).toBeNull(); // saved, but not allowed now: no data
    cleanup();
    W.grants.set("cash2", "money", true);
    await mount("sys-start", "cash2", "yours");
    expect(screen.getByText("120")).toBeTruthy();
  });
});
