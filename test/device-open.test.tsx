// @vitest-environment jsdom
// An app the manager closed (ADR 0172) does not start, whichever way a person comes to it: a link, its tile, or another app (an action on it, showing it inside).
import { act, cleanup, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const push = vi.fn();
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({ setNotificationHandler: () => undefined, addNotificationResponseReceivedListener: () => ({ remove: () => undefined }), setNotificationChannelAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock("react-native", async (orig) => ({ TVFocusGuideView: undefined, ...(await orig<object>()) }));
vi.doMock("@utopia/native/storage", () => ({})); // jsdom has a store of its own
await import("@utopia/tools/register");
await import("@utopia/runner/headless");
const { library } = await import("@utopia/device/device");
const { useEmbedData } = await import("@utopia/device/embedAccess");
const { takeRules } = await import("@utopia/net/manage");
const { run } = await import("@utopia/runtime/capabilities");
const { useApp } = await import("../src/shell/useApp");
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/library");
const { redirectSystemPath } = await import("../src/app/+native-intent");

const owner = keygen(), pkg = (id: string, more: object) => parseV1({
  name: id, description: "t", utopia: { v: 1, id, lists: { rows: { title: "text" } }, actions: { up: [{ set: "/n", value: 1 }] }, ...more },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0, rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }],
});
beforeEach(() => {
  localStorage.clear();
  library.install(pkg("till", { uses: ["diary/rows"] }));
  library.install(pkg("diary", { shares: ["rows"] }));
  for (const id of ["till", "diary"]) { library.grant(id); library.save(id, { n: 0, rows: [{ id: "a", title: `row of ${id}` }] }); }
});
afterEach(cleanup);
const manage = () => expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: 1, group: "g", name: "Counter", limits: { scope: "all" as const, apps: ["till"] } }, owner.secret), owner.key, "me")).toBe("");
/** The app's screen, as the route /app/<id> mounts it. */
const screen = async (id: string) => {
  const h = renderHook(() => useApp(id));
  await act(async () => void (await new Promise((r) => setTimeout(r, 150))));
  return [!!h.result.current.runtime, h.result.current.gate];
};
const byLink = (id: string) => /app\/([a-z0-9-]+)/.exec(redirectSystemPath({ path: `utopia://app/${id}` }))![1];
const byTile = async (id: string) => { push.mockClear(); await scope(["library.open"], true).run("library.open", { id }); return (push.mock.calls[0][0] as { params: { id: string } }).params.id; };

for (const [way, to] of [["link", byLink], ["tile", byTile]] as const) it(`by ${way}`, async () => {
  expect(await screen(await to("diary"))).toEqual([true, ""]);
  cleanup();
  manage();
  expect(await screen(await to("diary"))).toEqual([false, "managed"]);
  expect(await screen(await to("till"))).toEqual([true, ""]);
});
it("from another app: no action runs on it and it isn't shown inside", async () => {
  const act_ = () => run({ cap: "diary.up", args: {}, caller: { kind: "app", id: "till" }, declared: true }), seen = () => renderHook(() => useEmbedData("till", "diary")).result.current;
  expect((await act_()).ok).toBe(true);
  expect(seen()).toContain("row of diary");
  library.save("diary", { n: 0, rows: [{ id: "a", title: "row of diary" }] });
  manage();
  expect((await act_()).ok).toBe(false);
  expect((library.data("diary") as { n: number }).n).toBe(0);
  expect(seen()).toBe("locked");
});
