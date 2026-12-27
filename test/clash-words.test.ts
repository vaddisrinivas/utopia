// @vitest-environment jsdom
// What a two-device clash says: field names, never paths and row ids; Settings › Sync counts questions, as the badge does.
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const { library } = await import("@utopia/device/device");
const { SYSTEM } = await import("../src/shell/sys/registry");

const clash = (cell: string) => ({ id: cell, app: "tiny", row: "k3j9x", cell, path: `tiny/items/k3j9x/${cell}`, keep: "a", other: "b", at: 1e12 });
beforeEach(() => (localStorage.clear(), vi.restoreAllMocks()));

it("the inbox note names the fields", () => {
  library.lose([clash("title"), clash("due")]);
  const body = library.inbox()[0]!.body!;
  expect(body).toContain("Changed: title, due");
  expect(body).not.toContain("k3j9x");
});
it("the Sync page counts one question for one entry", () => {
  vi.spyOn(library, "folderAt").mockReturnValue("folder" as never);
  vi.spyOn(library, "conflicts").mockReturnValue([clash("title"), clash("due")] as never);
  vi.spyOn(library, "dataStates").mockReturnValue({ all: { state: "conflicted", pending: 0, conflicts: 2 }, apps: {} } as never);
  expect((SYSTEM.sync.state!({}) as { about: string }).about).toMatch(/^1 /);
});
