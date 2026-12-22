// Home-screen quick actions: the places on the icon, and a tap opening one through the shell's `open` command.
import { describe, expect, it, vi } from "vitest";

const run = vi.fn(async (p: object) => JSON.stringify(p));
let listener: (a: { params?: Record<string, unknown> }) => void = () => undefined;
const setItems = vi.fn(async () => undefined);
vi.mock("expo-quick-actions", () => ({ initial: { id: "/inbox", title: "Inbox", params: { path: "/inbox" } }, isSupported: async () => true, setItems, addListener: (f: typeof listener) => ((listener = f), { remove: vi.fn() }) }));
vi.mock("../src/shell/commands", () => ({ COMMANDS: [{ id: "open", run }] }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "ios" } })) }));

const { PLACES, startQuickActions } = await import("@utopia/native/quickActions");

describe("quick actions", () => {
  it("lists the places on the icon, with iOS's system icons, and opens the one that launched the app", async () => {
    startQuickActions();
    await vi.waitFor(() => expect(setItems).toHaveBeenCalled());
    const items = (setItems.mock.calls[0] as unknown as [{ id: string; title: string; icon?: string; params: { path: string } }[]])[0];
    expect(items.map((i) => i.id)).toEqual(PLACES.map((p) => p[1]));
    expect(items.every((i) => i.title && i.icon && i.params.path === i.id)).toBe(true);
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith({ path: "/inbox" }));
  });
  it("runs `open` for a tap, and ignores a path that isn't one of ours", async () => {
    run.mockClear();
    listener({ params: { path: "/create" } });
    listener({ params: { path: "/settings/lock" } });
    await vi.waitFor(() => expect(run).toHaveBeenCalledWith({ path: "/create" }));
    expect(run).toHaveBeenCalledTimes(1);
  });
});
