// @vitest-environment jsdom
// Home's page (ADR 0060, ADR 0079): Home is a JSON system app (apps/system/start.utopia.json) on the generic GridLayout. Edit mode turns on, a tap selects a cell, move/resize/remove/Undo
// change the stored page, the widget sheet adds a widget, and a text block edits in place.
import { withSample } from "@utopia/runtime/demoData";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import "@utopia/tools/register";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });
class RO { constructor(private cb: (e: unknown[]) => void) {} observe(t: Element) { this.cb([{ target: t, contentRect: { width: 400, height: 800, x: 0, y: 0 }, borderBoxSize: [{ inlineSize: 400, blockSize: 800 }] }]); } unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 400 });
Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 200 });

const { library } = await import("@utopia/device/device");
const { page } = await import("@utopia/device/page");
const { SysApp } = await import("../src/shell/sys");
const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const blocks = () => page.get();

beforeEach(() => {
  disk.clear();
  ["notes", "money"].forEach((id) => library.install(load(id)));
  library.save("money", withSample(load("money"), undefined)); // the examples, as a person asks for them
  page.set([{ id: "h", type: "heading", text: "Today" }, { id: "t", type: "text", text: "Hello" }, { id: "w", type: "widget", app: "money", widget: "glance", size: "m" }]);
});

const open = async () => {
  render(<SysApp id="start" />);
  await act(async () => fireEvent.click(await screen.findByText("Edit Home")));
};

describe("Home page on GridLayout", () => {
  it("Edit Home shows the edit buttons and Done leaves", async () => {
    await open();
    for (const name of ["Done", "Undo", "Redo", "Add widget", "Add block", "Templates"]) expect(await screen.findAllByRole("button", { name })).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Done" })));
    expect(await screen.findByText("Edit Home")).toBeTruthy();
  });
  it("select, move later, remove, then Undo brings it back", async () => {
    await open();
    await act(async () => fireEvent.click(await screen.findByRole("group", { name: "Select Today" })));
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Move later" })));
    await waitFor(() => expect(blocks().map((b) => b.id)).toEqual(["t", "h", "w"]));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove" })));
    await waitFor(() => expect(blocks().map((b) => b.id)).toEqual(["t", "w"]));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Undo" })));
    await waitFor(() => expect(blocks().map((b) => b.id)).toEqual(["t", "h", "w"]));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Redo" })));
    await waitFor(() => expect(blocks().map((b) => b.id)).toEqual(["t", "w"]));
  });
  it("a widget grows and shrinks among the sizes it offers", async () => {
    await open();
    await act(async () => fireEvent.click(await screen.findByRole("group", { name: /^Select (Glance|Money|w|widget)/i })));
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Larger" })));
    await waitFor(() => expect((blocks().find((b) => b.id === "w") as { size: string }).size).not.toBe("m"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Smaller" })));
    await waitFor(() => expect((blocks().find((b) => b.id === "w") as { size: string }).size).toBe("m"));
  });
  it("Add block adds a divider; typing in a text block edits it", async () => {
    await open();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add block" })));
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Divider" })));
    await waitFor(() => expect(blocks().some((b) => b.type === "divider")).toBe(true));
    expect(await screen.findByRole("button", { name: "Move earlier" })).toBeTruthy(); // the new block is selected: its bar is showing
    const note = await screen.findByLabelText("Note");
    await act(async () => fireEvent.change(note, { target: { value: "Hi there" } }));
    await waitFor(() => expect((blocks().find((b) => b.id === "t") as { text: string }).text).toBe("Hi there"));
  });
});

describe("New widget (a JSON system app)", () => {
  it("catalog widget: review it, allow what it reads, save, and it is on Home's page", async () => {
    render(<SysApp id="widgetnew" />);
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Water +1" }))); // an example chip builds its widget with no model
    const allow = await screen.findAllByRole("button", { name: /^Allow reading/ });
    expect(allow.length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Add to Home" }).getAttribute("aria-disabled")).toBe("true"); // nothing is saved before the person allowed what it reads
    for (const b of allow) await act(async () => fireEvent.click(b));
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Add to Home" })));
    await waitFor(() => expect(blocks().some((b) => b.type === "widget" && b.app === "yours")).toBe(true));
  });
  it("a ready-made widget never takes the place of one's own with the same id", async () => {
    const { widgetCatalog } = await import("@utopia/device/page"), { build, custom } = await import("@utopia/device/widgets"), { scope } = await import("../src/shell/capabilities");
    const id = widgetCatalog[0]!.widget.id, sys = scope(["widgetnew", "widgetnew.review"], true), draft = () => JSON.parse((sys.state({}) as unknown as { widgetnew: { draft: { json: string }[] } }).widgetnew.draft[0]!.json) as { id: string };
    await sys.run("widgetnew.review", { id });
    expect(draft().id).toBe(id);
    custom.save(build({ title: "Mine", sources: [], layout: "stat", id }));
    await sys.run("widgetnew.review", { id });
    expect(draft().id).toBe(`${id}-2`);
    custom.remove(id);
  });
  it("build it by hand: Preview waits for a title, an app and what to read", async () => {
    render(<SysApp id="widgetnew" />);
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "Build it by hand" })));
    expect((await screen.findByRole("button", { name: "Preview" })).getAttribute("aria-disabled")).toBe("true");
    await act(async () => fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Cash" } }));
    await act(async () => fireEvent.change(screen.getByLabelText("App id"), { target: { value: "money" } }));
    await act(async () => fireEvent.change(screen.getByLabelText("What to read"), { target: { value: "/balance" } }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Preview" })));
    expect(await screen.findAllByRole("button", { name: /^Allow reading/ })).toBeTruthy();
  });
  it("the sample row comes after everything else, only once Home rests, and asks before it clears", async () => {
    const samples = () => ((library.data("money")?.expenses as { $demo?: unknown }[] | undefined) ?? []).length;
    render(<SysApp id="start" />);
    const edit = await screen.findByText("Edit Home");
    if (!screen.queryByRole("button", { name: "Clear sample data" })) await waitFor(() => expect(screen.getByRole("button", { name: "Clear sample data" })).toBeTruthy(), { timeout: 5000 });
    const clear = screen.getByRole("button", { name: "Clear sample data" });
    expect(edit.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const before = samples();
    await act(async () => fireEvent.click(clear));
    await screen.findByText("Clear the sample data of every app?");
    expect(samples()).toBe(before);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(samples()).toBe(before);
    await act(async () => fireEvent.click(clear));
    await act(async () => fireEvent.click(screen.getAllByRole("button", { name: "Clear sample data" }).at(-1)!));
    await waitFor(() => expect(clear.isConnected).toBe(false));
  });
});
