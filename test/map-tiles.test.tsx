// @vitest-environment jsdom
// Map tiles in a browser are asked for as plain pictures: with a header of our own Safari asks the tile server first, is refused, and the map stays blank. A phone sends no name of its own, so there the header stays.
import { cleanup, render } from "@testing-library/react";
import { Platform } from "react-native";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
const got = vi.hoisted(() => ({ sources: [] as { uri: string; headers?: object }[] }));
vi.mock("expo-image", async (orig) => ({ ...(await orig<object>()), Image: (p: { source: { uri: string } }) => (got.sources.push(p.source), null) }));
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { CATALOG_ID } = await import("@utopia/runtime/package"), { parseV1 } = await import("./support/v1");
afterEach(() => { cleanup(); got.sources = []; });
const show = () => render(<AppView runtime={new AppRuntime(parseV1({ name: "t", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts: ["openstreetmap.org"] }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, components: [{ id: "root", component: "Column", children: ["m"] }, { id: "m", component: "Map", lat: 1, lng: 1 }] } }] }), undefined, { save: () => undefined })} />);
it.each([[true, 0], [false, 9]])("in a browser: %s, tiles with a header: %i of 9", (web, n) => {
  const was = Platform.OS; (Platform as { OS: string }).OS = web ? "web" : "android";
  try { show(); } finally { (Platform as { OS: string }).OS = was; }
  expect(got.sources).toHaveLength(9);
  expect(got.sources.filter((s) => s.headers)).toHaveLength(n);
});
