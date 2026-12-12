// @vitest-environment jsdom
// "Start from a template" in Create and "Other ways to use this" on an app: families, then the catalog's own apps (never copies).
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
const push = vi.fn(), replace = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace, canDismiss: () => false } }));
const app = (id: string, name: string, description: string, category: string) => ({ name, description, utopia: { v: 1, id, category, icon: "✅" } });
const CATALOG = [app("todo", "To-do", "A plain list.", "Work"), app("todo-wedding", "Wedding", "Month-by-month checklist.", "Family"), app("budget", "Budget", "Where it goes.", "Money")];
vi.doMock("../src/utopia/bundled", () => ({ catalog: async () => CATALOG, PRESET_BASE: { "todo-wedding": "todo" } }));
afterEach(() => { cleanup(); push.mockClear(); replace.mockClear(); });

const { Templates } = await import("../src/shell/create/Templates");
const { Ways } = await import("../src/shell/Ways");

describe("Start from a template", () => {
  it("offers the families, then a family's ready apps (bases with other ways first), or blank", async () => {
    const blank = vi.fn();
    render(<Templates onBlank={blank} />);
    await waitFor(() => screen.getByRole("button", { name: /Tasks and checklists · 2/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start blank" }));
    expect(blank).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Tasks and checklists/ }));
    expect(screen.getByText("To-do")).toBeTruthy();
    expect(screen.getByText("Wedding")).toBeTruthy();
    expect(screen.getByText("Month-by-month checklist.")).toBeTruthy(); // the one-line example
    fireEvent.click(screen.getByRole("button", { name: "All families" }));
    expect(screen.getByRole("button", { name: /Money, budget and bills · 1/ })).toBeTruthy();
  });
});

describe("Other ways to use this", () => {
  it("lists the base and presets next to an app, each with its example", async () => {
    render(<Ways id="todo-wedding" open onClose={() => undefined} />);
    await waitFor(() => screen.getByText("To-do"));
    expect(screen.getByText("A plain list.")).toBeTruthy();
    expect(screen.queryByText("Wedding")).toBeNull(); // not itself
  });
  it("says so when an app has none", async () => {
    render(<Ways id="budget" open onClose={() => undefined} />);
    await waitFor(() => screen.getByText("This app has no other ways yet."));
  });
});
