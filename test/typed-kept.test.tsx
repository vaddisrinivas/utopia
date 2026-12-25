// @vitest-environment jsdom
// A sentence a person typed is never lost when there is no AI yet (W0001-003, 025).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
vi.stubGlobal("fetch", async () => { throw new Error("no network"); });
const { SysApp } = await import("../src/shell/sys");
const settle = () => act(() => new Promise((r) => setTimeout(r, 300)));
const box = () => screen.getByLabelText("Message") as HTMLInputElement;

describe("typed words with no AI set up", () => {
  it("the line brought to Ask Utopia waits in its box, and Send does not throw it away", async () => {
    render(<SysApp id="chat" params={{ q: "add bread to my shopping list" }} />);
    await settle();
    expect(box().value).toBe("add bread to my shopping list");
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await settle();
    expect(box().value).toBe("add bread to my shopping list");
  });
  it("Create takes the description first, and keeps it across setting up the AI and a reload", async () => {
    render(<SysApp id="create" />);
    await settle();
    fireEvent.change(box(), { target: { value: "track my plants" } });
    await settle();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add a key" })));
    const { router } = await import("expo-router");
    await settle();
    expect(router.push).toHaveBeenCalledWith("/settings/ai");
    await settle();
    expect(disk.get("utopia:createText")).toBe("track my plants");
    cleanup(); // the page is closed or reloaded
    render(<SysApp id="create" />);
    await settle();
    expect(box().value).toBe("track my plants");
  });
});
