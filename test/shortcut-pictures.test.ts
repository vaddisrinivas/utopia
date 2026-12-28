// What Android's launcher is handed for its long-press menu (src/shell/voice.ts): an app's icon as a letter of the icon font or an emoji, with its colour, never the icon's name.
import { beforeEach, expect, it, vi } from "vitest";
import * as RN from "react-native";
import glyphMap from "@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json";

const m = vi.hoisted(() => ({ index: [] as string[], apps: {} as Record<string, object> }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, requireOptionalNativeModule: () => ({ setIndex: (j: string) => void m.index.push(j), reply: () => undefined, addListener: () => ({ remove() {} }) }) }));
vi.mock("@utopia/ai/brain", () => ({ probeDevice: async () => undefined }));
vi.mock("@utopia/device/device", () => ({ library: { onSave: () => () => undefined, get: (id: string) => m.apps[id] ?? null } }));
vi.mock("@utopia/device/glance", () => ({ glance: () => ({ v: 1, at: 1, apps: [] }) }));
vi.mock("@utopia/device/quick", () => ({ linkOf: () => "", onQuick: () => () => undefined, withApps: () => [] }));
vi.mock("../packages/device/watchLink", () => ({ watchAsks: () => () => undefined, watchGlanceTo: () => undefined }));
vi.mock("../packages/device/watchPost", () => ({ startWatchMail: () => () => undefined }));
vi.mock("@utopia/device/voice", () => ({ findApp: () => undefined, voice: async () => ({ ok: true, text: "" }), voiceIndex: () => ({ v: 1, apps: [...Object.entries(m.apps).map(([id, p]) => ({ id, name: id, icon: (p as { utopia: { icon: string } }).utopia.icon, actions: [] })), { id: "shell", name: "Utopia", actions: [] }] }) }));
vi.mock("@utopia/core/ui", () => ({ toast: () => undefined }));
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
vi.mock("@utopia/native/reminders", () => ({ tell: () => undefined }));
const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
const { startVoice } = await import("../src/shell/voice");

const app = (id: string, icon: string, color?: string) => ({ name: id, utopia: { id, icon, color } });
beforeEach(() => { m.index = []; m.apps = { money: app("money", "cash-fast", "#0f766e"), audio: app("audio", "🎵") }; });

it("Android gets the drawing and the colour", () => {
  const os = RN.Platform.OS; RN.Platform.OS = "android"; startVoice(); RN.Platform.OS = os;
  expect(JSON.parse(m.index[0]!).apps).toEqual([
    { id: "money", name: "money", icon: String.fromCodePoint(glyphMap["cash-fast"]), color: "#0f766e", actions: [] },
    { id: "audio", name: "audio", icon: "🎵", actions: [] },
    { id: "shell", name: "Utopia", actions: [] },
  ]);
});
