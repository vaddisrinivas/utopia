// The lock screen draws a live status edge to edge: without a margin of its own its title and bar touched the card's rounded corner.
import type { ReactElement } from "react";
import { expect, it, vi } from "vitest";
const made = vi.hoisted(() => ({ layout: null as null | ((p: object) => { banner: ReactElement<{ modifiers?: object[] }> }) }));
vi.mock("@expo/ui/swift-ui", () => Object.fromEntries(["HStack", "ProgressView", "Text", "VStack"].map((n) => [n, n])));
vi.mock("@expo/ui/swift-ui/modifiers", () => Object.fromEntries(["font", "foregroundStyle", "lineLimit", "padding"].map((n) => [n, (v: unknown) => ({ [n]: v })])));
vi.mock("expo-widgets", () => ({ createLiveActivity: (_: string, layout: never) => { made.layout = layout; return {}; } }));

it("the banner has a margin on every side", async () => {
  (await import("../packages/native/liveLayout.ios")).liveFactory();
  expect(made.layout!({ title: "Tea", line: "Halfway", progress: 0.5 }).banner.props.modifiers).toContainEqual({ padding: { all: 16 } });
});
