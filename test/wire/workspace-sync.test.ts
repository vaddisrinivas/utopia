// W1 (ADR 0062, ADR 0069): the workspace record (people, groups, devices) travels in the sync snapshot, so a second device enforces the same rules.
import { expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
const mem = (): Storage => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as never; };

it("a workspace made on one device is enforced on another after a sync", async () => {
  const { library } = await import("@utopia/device/device");
  const { workspaces, workspaceDeny } = await import("@utopia/runtime/perms");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mem() });
  workspaces.set({ id: "fam", owner: "o", groups: { kids: ["data.read", "!data.write"] }, people: { kid: ["kids"] }, devices: { d1: { person: "kid" } } });
  const snap = JSON.parse(JSON.stringify(library.snapshot()));
  expect(snap.workspaces.fam.owner).toBe("o");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mem() }); // the second device
  expect(workspaceDeny({ kind: "device", id: "d1", workspace: "fam" }, "data.write")).toBeNull(); // no record yet: not gated
  library.apply(snap);
  expect(workspaceDeny({ kind: "device", id: "d1", workspace: "fam" }, "data.write")).toMatch(/don't allow/);
});
