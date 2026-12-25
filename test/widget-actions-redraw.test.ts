// An app installed or allowed adds its shortcuts without a quick-list change: the Actions widget is redrawn on leaving Utopia (WIDGETS).
import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ items: [] as { key: string; label: string }[], state: [] as ((s: string) => void)[], during: () => {} }));
vi.mock("@utopia/device/quick", () => ({ onQuick: () => () => undefined, quick: () => [], runTapped: async () => undefined, withApps: () => (m.during(), m.items) }));
vi.mock("@utopia/native/reminders", () => ({ tell: () => undefined }));
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
vi.mock("expo-widgets", () => ({ addUserInteractionListener: () => ({ remove: () => undefined }) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AppState: { currentState: "active", addEventListener: (_: string, f: (s: string) => void) => (m.state.push(f), { remove() {} }) } }));

it("redraws with an app's new shortcut when Utopia goes to the background", async () => {
  const { startActions } = await import("@utopia/native/actionWidget");
  const draw = vi.fn();
  startActions(draw, async () => []);
  await vi.waitFor(() => expect(draw).toHaveBeenCalled());
  m.items = [{ key: "bp", label: "New reading" }];
  m.state.forEach((f) => f("background"));
  await vi.waitFor(() => expect(draw.mock.calls.at(-1)![0].items).toEqual(m.items));
});

it("keeps a tap that lands while the redraw is being built", async () => {
  const { startActions } = await import("@utopia/native/actionWidget");
  const store: { k: string; at: number }[] = [], draw = vi.fn();
  startActions(draw, async () => [...store]);
  await vi.waitFor(() => expect(draw).toHaveBeenCalled());
  draw.mockClear();
  m.during = () => void (store.length || store.push({ k: "bp", at: 1 }));
  m.state.at(-1)!("background");
  await vi.waitFor(() => expect(draw).toHaveBeenCalled());
  m.during = () => {};
  expect(draw.mock.calls[0][0].tapped).toEqual(store);
});
