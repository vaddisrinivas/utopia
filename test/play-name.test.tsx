// @vitest-environment jsdom
// @no-shell
// Live play tells the other players the name given in Settings › You, never the device's own name, which often holds a person's (ADR 0201).
import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const got = vi.hoisted(() => ({ name: undefined as unknown, params: {} as Record<string, string> }));
const take = (p: { name?: unknown }) => ((got.name = p.name), null);
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, Platform: { OS: "web", select: (o: Record<string, unknown>) => o.web ?? o.default }, requireNativeModule: () => ({}), requireNativeView: () => () => null, isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined }));
vi.mock("expo-router", () => ({ Stack: { Screen: () => null }, router: {}, useLocalSearchParams: () => got.params }));
vi.mock("@utopia/device/device", () => ({ whoAmI: () => "Asha Rao's phone" })); // the device's own name: must not be what is sent
vi.mock("@utopia/core/AppView", () => ({ AppPage: () => null }));
vi.mock("@utopia/device/relay", () => ({ relay: () => "" }));
vi.mock("../src/shell/sys", () => ({ SysApp: () => null }));
vi.mock("../src/shell/sys/play", () => ({ joining: () => ({ code: "ABCDEFGH", relay: "https://relay.test" }) }));
vi.mock("../src/games/Controller.dom", () => ({ default: take }));
vi.mock("../src/games/Frame.dom", () => ({ default: take }));
vi.mock("../src/games/bridge", () => ({ bridge: () => async () => undefined }));
vi.mock("../src/games/sandbox", () => ({ frameDoc: () => "" }));
vi.mock("../src/games/store", () => ({ allowFor: () => "", backendFor: () => ({ flush: () => undefined }), filesOf: () => ({ entry: {}, files: [] }), gameOf: () => undefined, liveStun: () => "" }));
const { setMyName } = await import("@utopia/util/profile");
const pages = { play: (await import("../src/app/play/[code]")).default, game: (await import("../src/app/game/[id]")).default };

beforeEach(() => { localStorage.clear(); got.name = undefined; got.params = { code: "ABCDEFGH", id: "orb", play: "1" }; });
it.each(["play", "game"] as const)("%s", (which) => {
  const Page = pages[which];
  render(<Page />);
  expect(got.name).toBe(""); // the others see "Player" (cleanName, packages/sync/live.ts)
  setMyName("Asha");
  render(<Page />);
  expect(got.name).toBe("Asha");
});
