// A car's asks (ADR 0035; src/shell/voice.ts): Android Auto and CarPlay send `via: "car"`, which runs as its own caller, and what needs a yes waits for the phone.
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ reply: [] as string[][], glance: [] as string[], ask: null as null | ((r: { id: string; json: string }) => Promise<void>), via: [] as string[], n: 0, done: { ok: true, text: "Done" } as Record<string, unknown> }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => ({ setIndex: () => undefined, setGlance: (j: string) => m.glance.push(j), reply: (id: string, j: string) => m.reply.push([id, j]), addListener: (_: string, f: typeof m.ask) => ((m.ask = f), { remove: () => undefined }) }) })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ AppState: { addEventListener: () => ({ remove: () => undefined }), currentState: "background" } })) }));
vi.mock("@utopia/ai/brain", () => ({ probeDevice: async () => undefined }));
vi.mock("@utopia/device/device", () => ({ library: { onSave: () => () => undefined } }));
vi.mock("@utopia/device/glance", () => ({ glance: () => ({ v: 1, at: 1, apps: [], n: ++m.n }) }));
vi.mock("@utopia/device/quick", () => ({ linkOf: () => "", onQuick: () => () => undefined, withApps: () => [] }));
vi.mock("../src/shell/watch", () => ({ watchAsks: () => () => undefined, watchGlanceTo: () => undefined }));
vi.mock("../src/shell/watchmail", () => ({ startWatchMail: () => () => undefined }));
vi.mock("@utopia/device/voice", () => ({ voiceIndex: () => ({ apps: [] }), voice: async (_r: unknown, _h: boolean, _a: unknown, _s: boolean, via: string) => (m.via.push(via), { ...m.done }) }));
vi.mock("@utopia/util/brand", async (orig) => ({ ...(await orig<typeof import("@utopia/util/brand")>()), ...(({ BRAND: { scheme: "utopia" } })) }));
vi.mock("@utopia/core/ui", () => ({ toast: () => undefined }));
vi.mock("../src/shell/strings", async (orig) => ({ ...(await orig<object>()), t: (k: string) => `<${k}>` })); // the rest stays real: the renderer host reads lh, locale, track
const { startVoice } = await import("../src/shell/voice");

beforeEach(() => { m.reply = []; m.glance = []; m.via = []; m.done = { ok: true, text: "Done" }; startVoice(); });

describe("a car's asks", () => {
  it("run as the caller car, and any other ask as voice", async () => {
    await m.ask!({ id: "1", json: JSON.stringify({ do: "run", app: "water", action: "up", via: "car" }) });
    await m.ask!({ id: "2", json: JSON.stringify({ do: "run", app: "water", action: "up", via: "root" }) }); // not a caller a native side may claim
    expect(m.via).toEqual(["car", "voice"]);
  });
  it("hold what needs a yes for the phone, in the person's words", async () => {
    m.done = { ok: true, text: "Confirm in Water log", open: "voice/run?app=water&action=clear_log" };
    await m.ask!({ id: "1", json: JSON.stringify({ do: "run", app: "water", action: "clear_log", via: "car" }) });
    expect(JSON.parse(m.reply[0][1])).toMatchObject({ text: "<car.confirm>" });
    m.reply = [];
    await m.ask!({ id: "2", json: JSON.stringify({ do: "run", app: "water", action: "clear_log" }) });
    expect(JSON.parse(m.reply[0][1])).toMatchObject({ text: "Confirm in Water log" }); // Siri's own words stay
  });
  it("hands the car its words in the glance", () => {
    expect(JSON.parse(m.glance.at(-1)!).words).toMatchObject({ today: "<car.today>", confirm: "<car.confirm>", phone: "<car.phone>" });
  });
});
