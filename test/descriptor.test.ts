// @no-shell
// thisDevice(): this device's descriptor from facts the shell knows, and nothing that changes by the minute.
import { describe, expect, it, vi } from "vitest";

const rn = vi.hoisted(() => ({ Platform: { OS: "ios" as string }, Dimensions: { get: () => ({ width: 400, height: 900, scale: 3 }) } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(rn) }));

describe("thisDevice", () => {
  it("is a valid device.descriptor for a phone, longest side first, with no battery or online", async () => {
    const { deviceDescriptor } = await import("../contracts/schemas");
    const { thisDevice, setHardware } = await import("@utopia/runtime/descriptor");
    setHardware({ name: "Pixel", model: "Pixel 7", memory: 8 * 1073741824 });
    const d = thisDevice("abc");
    expect(deviceDescriptor.safeParse(d).success).toBe(true);
    expect(d).toMatchObject({ id: "abc", platform: "ios", name: "Pixel", surfaces: ["screen"], screen: { w: 900, h: 400, touch: true }, input: ["touch"], power: "battery", compute: { memoryMb: 8192 } });
    expect(d.roles).toEqual(["screen", "controller", "sensor"]);
    expect(Object.keys(d).filter((k) => /battery|online|level/i.test(k))).toEqual([]);
  });
  it("a web build says its platform, which targets reads as web and desktop", async () => {
    rn.Platform.OS = "web";
    const { thisDevice } = await import("@utopia/runtime/descriptor");
    const { hereDevices } = await import("@utopia/runtime/targets");
    expect(hereDevices(thisDevice())).toEqual(["web", "desktop"]);
    rn.Platform.OS = "ios";
    expect(hereDevices(thisDevice())).toEqual(["phone"]);
  });
});
