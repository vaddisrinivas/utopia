// @vitest-environment jsdom
// "Start from a template" in Create and "Other ways to use this" on an app: families, then the catalog's own apps (never copies).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
const push = vi.fn(), replace = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace, canDismiss: () => false }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
const app = (id: string, name: string, description: string, category: string) => ({ name, description, utopia: { v: 1, id, category, icon: "✅" } });
const CATALOG = [app("todo", "To-do", "A plain list.", "Work"), app("todo-wedding", "Wedding", "Month-by-month checklist.", "Family"), app("budget", "Budget", "Where it goes.", "Money")];
vi.doMock("../src/utopia/bundled", () => ({ catalog: async () => CATALOG, PRESET_BASE: { "todo-wedding": "todo" } }));
afterEach(() => { cleanup(); push.mockClear(); replace.mockClear(); });

const { SysApp } = await import("../src/shell/sys");

describe("Start from a template", () => {
  it("offers the families, then a family's ready apps (bases with other ways first), or blank", async () => {
    render(<SysApp id="create" />);
    await waitFor(() => screen.getByRole("button", { name: /Tasks and checklists · 2/ }));
    expect(screen.getByRole("button", { name: "Start blank" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tasks and checklists/ }));
    expect(await screen.findByText("To-do")).toBeTruthy();
    expect(screen.getByText("Wedding")).toBeTruthy();
    expect(screen.getByText("Month-by-month checklist.")).toBeTruthy(); // the one-line example
    fireEvent.click(screen.getByRole("button", { name: /All families/ }));
    expect(await screen.findByRole("button", { name: /Money, budget and bills · 1/ })).toBeTruthy();
  });
});

describe("Other ways to use this (the `ways` capability)", () => {
  it("lists the base and presets next to an app, each with its example, and says so when there are none", async () => {
    await import("../src/shell/sys/ways");
    const { scope } = await import("../src/shell/capabilities"), ways = scope(["ways"], true);
    await ways.warm();
    const of = (id: string) => ways.state({ id }).ways as unknown as { list: { name: string; example: string }[]; none: unknown[] };
    expect(of("todo-wedding").list).toEqual(expect.arrayContaining([expect.objectContaining({ name: "To-do", example: "A plain list." })]));
    expect(of("todo-wedding").list.some((x) => x.name === "Wedding")).toBe(false); // not itself
    expect(of("budget").none).toHaveLength(1);
  });
});
