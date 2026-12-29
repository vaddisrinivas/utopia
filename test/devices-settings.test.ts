// @vitest-environment jsdom
// Settings › Devices (apps/system/devices.utopia.json) for a person who has not turned sync on: the page says where adding a device happens.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/devices");
const { library } = await import("@utopia/device/device");

const state = () => scope(["devices"], true).state().devices as { syncOff: unknown[] };

it("with sync off it says how to add a device; with sync on it does not", () => {
  expect(state().syncOff).toHaveLength(1);
  library.setSync({ relay: "http://localhost:1", code: "test-code-for-devices" });
  expect(state().syncOff).toHaveLength(0);
  const app = JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8"));
  expect(JSON.stringify(app)).toContain('"/$sys/devices/syncOff"');
});

it("Recover anyway is the recover action with the person's word; the first button does not give it", async () => {
  const { parsePackage, initialData } = await import("@utopia/runtime/package"), { AppRuntime } = await import("@utopia/runtime/runtime");
  const p = parsePackage(JSON.parse(readFileSync("apps/system/devices.utopia.json", "utf8")), true), sent: unknown[] = [];
  const rt = new AppRuntime(p, initialData(p) as never, { save: () => undefined, toast: () => undefined, native: async (_k, a) => void sent.push((a as { anyway?: unknown }).anyway) });
  await rt.call("recover"); await rt.call("recover", { anyway: true });
  expect(sent.map((v) => v === true)).toEqual([false, true]);
  expect(JSON.stringify(p)).toContain('{"name":"recover","context":{"anyway":true}}');
});

it("Recover with the key asks for the key before this device's own check", async () => {
  const start = await import("@utopia/device/startOver"), check = vi.spyOn(start, "mayMoveLocks").mockResolvedValue(false), s = scope(["devices", "devices.recover"], true);
  expect(await s.run("devices.recover", { key: " " })).toBe("✗ Type your recovery key first.");
  expect(check).not.toHaveBeenCalled();
  await s.run("devices.recover", { key: "abcd" });
  expect(check).toHaveBeenCalledTimes(1);
  check.mockRestore();
});

it("changes held back are shown with the claimed name, looked into, taken into the library, or dropped on the second tap", async () => {
  const crdt = await import("@utopia/runtime/session/crdt"), { keepBack } = await import("@utopia/sync/hold");
  const s = scope(["devices", "devices.inside", "devices.take", "devices.drop"], true), now = () => (s.state().devices as { ended: { groups: { id: string; line: string }[] }[] }).ended[0]?.groups ?? [];
  const plant = (title: string) => {
    crdt.identify("lost000000000000", "Lost\nphone");
    const lost = crdt.load(); crdt.edit(lost, { order: [] }, { order: [], data: { notes: { title } } }); const theirs = (crdt.wire(lost) as { crdt: unknown }).crdt;
    crdt.identify("me00000000000000", "Mac");
    keepBack(crdt.load(library.nearWire().crdt), theirs);
  };
  expect(now()).toEqual([]);
  plant("theirs");
  const [g] = now();
  expect(g!.line).toContain("Says it is from “Lost phone”");
  expect(JSON.stringify(await s.run("devices.inside", { id: g!.id }))).toContain("notes › title: theirs");
  expect(JSON.stringify(library.nearWire())).not.toContain("theirs");
  expect(await s.run("devices.take", { id: g!.id })).toMatch(/^✓/);
  expect(JSON.stringify(library.nearWire())).toContain("theirs");
  expect(now()).toEqual([]);
  plant("again");
  expect(await s.run("devices.drop", { id: now()[0]!.id })).toMatch(/Tap Drop again/);
  expect(now()).toHaveLength(1);
  await s.run("devices.drop", { id: now()[0]!.id });
  expect(now()).toEqual([]);
  expect(JSON.stringify(library.nearWire())).not.toContain("again");
});
