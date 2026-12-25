// @vitest-environment jsdom
// /game/<id>?url= takes an entry from any address: "Reviewed" is only for one signed by this build's publisher (our own catalog).
import { describe, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";

const ours = vi.hoisted(() => ({ secret: "22".repeat(32) }));
vi.mock("@utopia/runtime/toolload", async (orig) => ({ ...(await orig<object>()), PUBLISHER: (await import("@utopia/spec/sign")).keyOf(ours.secret) }));
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off
const clip = vi.hoisted(() => ({ text: "" }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings/devices", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("expo-clipboard", () => ({ setStringAsync: async (t: string) => void (clip.text += t), getStringAsync: async () => "" }));
await import("@utopia/tools/register");
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/play");

const entry = { name: "Maze", description: "d", repo: "https://github.com/a/maze", commit: "a".repeat(40), licence: "MIT", credit: "A", entry: "i.html", thumbnail: "i.html", category: "2D", files: [{ path: "i.html", sha256: "0".repeat(64), bytes: 1 }] };
let served: object;
vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => served }));

/** What the permission screen says about the entry at `url`. */
const shown = async (id: string, e: object) => {
  served = e;
  const s = scope(["game"], true), p = { id, url: "https://elsewhere.test/entry.json" };
  await s.warm(p);
  const g = s.state(p).game as { entry: { reviewed: unknown[]; unreviewed: unknown[] }[] };
  return [g.entry[0].reviewed.length, g.entry[0].unreviewed.length];
};

describe("who a game is reviewed by", () => {
  it("an unsigned or a stranger's signed entry is not", async () => {
    expect(await shown("a", entry)).toEqual([0, 1]);
    expect(await shown("b", sign(entry, keygen().secret))).toEqual([0, 1]);
  });
  it("our publisher's is, but not once changed", async () => {
    expect(await shown("c", sign(entry, ours.secret))).toEqual([1, 0]);
    expect(await shown("d", { ...sign(entry, ours.secret), name: "Other" })).toEqual([0, 1]);
  });
  it("a stranger's game added before loses the label too", async () => {
    localStorage.setItem("utopia:gamefiles:old", JSON.stringify({ entry: { ...entry, hosts: [], needs: {} }, files: {}, reviewed: true, signer: sign(entry, keygen().secret).signature.key }));
    expect(await shown("old", entry)).toEqual([0, 1]);
  });
});
