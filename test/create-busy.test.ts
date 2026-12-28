// @vitest-environment jsdom
// Create's talk box: what is sent while a build runs comes back, and the confirm screen shows however the box was reached.
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ generate: vi.fn() }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
vi.mock("@utopia/device/device", async (real) => {
  const d = await real<Record<string, any>>();
  return { ...d, library: { ...d.library, ai: () => ({ name: "Claude" }), aiUrl: () => "", get: () => undefined } };
});
vi.mock("@utopia/ai/ai", async (real) => ({ ...(await real<object>()), generate: h.generate, onDevice: async () => "" }));
vi.mock("@utopia/ai/specedit", () => ({ confirmView: () => ({ spec: "s" }), editSpec: (s: object) => s }));
vi.mock("@utopia/ai/selfcheck", () => ({ probeNotes: async () => [] }));
vi.mock("@utopia/runtime/bundled", () => ({ PRESET_BASE: {}, catalog: async () => [] }));

await import("../src/shell/sys/create");
const { scope } = await import("../src/shell/capabilities");
const sys = scope(["create", "create.send", "create.confirmDone"], true);

it("shows the confirm screen from the templates screen, and gives back a message sent meanwhile", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  h.generate.mockImplementation(async (_ai, _m, _d, _status, o) => { await o.confirm({ id: "s" }); throw new Error("stop"); });
  sys.reset({} as never);
  const first = sys.run("create.send", { text: "a habit app" } as never);
  await vi.waitFor(() => expect((sys.state().create as any).confirm.length).toBe(1));
  expect(await sys.run("create.send", { text: "and a chart" } as never)).toBe("and a chart");
  await sys.run("create.confirmDone", { ok: false } as never);
  expect(await first).toBe("");
});
