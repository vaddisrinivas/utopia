// @vitest-environment jsdom
// Enter in the one box never installs: an app you don't have opens its Discover page.
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), canDismiss: () => false, setParams: vi.fn() };
vi.doMock("expo-router", () => ({ router }));
const listed = { name: "Zebra Ledger", description: "", messages: [], utopia: { id: "zebra-ledger" } };
vi.doMock("@utopia/runtime/bundled", async (o) => ({ ...(await o<object>()), catalog: async () => [listed] }));
const { SYSTEM } = await import("../src/shell/sys");

describe("Enter on an app to get", () => {
  it("opens its Discover page", async () => {
    await SYSTEM.find.warm?.();
    await (SYSTEM.find.ops!.type as (a: object, p: object) => unknown)({ q: "zebra led" }, {});
    await (SYSTEM.find.ops!.first as (a: object, p: object) => unknown)({}, {});
    expect(router.setParams).toHaveBeenCalledWith({ q: "zebra led" }); // the address keeps what was typed
    expect(router.push).toHaveBeenCalledWith({ pathname: "/discover", params: { q: "Zebra Ledger" } });
  });
});
