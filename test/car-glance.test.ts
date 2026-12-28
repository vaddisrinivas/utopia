// A car's asks (ADR 0035; src/shell/voice.ts): Android Auto and CarPlay send `via: "car"`, which runs as its own caller, and what needs a yes waits for the phone.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workOf } from "@utopia/net/manage";
vi.mock("@utopia/net/manage", async (orig) => ({ ...(await orig<object>()), workOf: vi.fn(() => false) }));

const m = vi.hoisted(() => ({ told: [] as unknown[][], wrist: null as null | ((a: object) => Promise<string>), reply: [] as string[][], glance: [] as string[], watch: [] as string[], ask: null as null | ((r: { id: string; json: string }) => Promise<void>), via: [] as string[], n: 0, done: { ok: true, text: "Done" } as Record<string, unknown> }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => ({ setIndex: () => undefined, setGlance: (j: string, watch: string) => (m.glance.push(j), m.watch.push(watch)), reply: (id: string, j: string) => m.reply.push([id, j]), addListener: (_: string, f: typeof m.ask) => ((m.ask = f), { remove: () => undefined }) }) })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ AppState: { addEventListener: () => ({ remove: () => undefined }), currentState: "background" } })) }));
vi.mock("@utopia/ai/brain", () => ({ probeDevice: async () => undefined }));
vi.mock("@utopia/device/device", () => ({ library: { onSave: () => () => undefined } }));
vi.mock("@utopia/util/libraryPort", async (orig) => ({ ...(await orig<object>()), library: { get: (id: string) => (id ? { utopia: { id } } : null), data: () => undefined } }));
vi.mock("@utopia/device/glance", () => ({ glance: (_max?: number, mine?: boolean) => ({ v: 1, at: 1, apps: mine ? [] : [{ id: "work" }], n: ++m.n }) }));
vi.mock("@utopia/device/quick", () => ({ linkOf: () => "", onQuick: () => () => undefined, withApps: () => [] }));
vi.mock("../packages/device/watchLink", () => ({ watchAsks: (f: typeof m.wrist) => ((m.wrist = f), () => undefined), watchGlanceTo: () => undefined }));
vi.mock("../packages/device/watchPost", () => ({ startWatchMail: () => () => undefined }));
vi.mock("@utopia/device/voice", () => ({ findApp: (id: string) => (id ? { utopia: { id } } : undefined), voiceIndex: () => ({ apps: [] }), voice: async (_r: unknown, _h: boolean, _a: unknown, _s: boolean, via: string) => (m.via.push(via), { ...m.done }) }));
vi.mock("@utopia/util/brand", async (orig) => ({ ...(await orig<typeof import("@utopia/util/brand")>()), ...(({ BRAND: { scheme: "utopia" } })) }));
vi.mock("@utopia/core/ui", () => ({ toast: () => undefined }));
vi.mock("../src/shell/strings", async (orig) => ({ ...(await orig<object>()), t: (k: string) => `<${k}>` })); // the rest stays real: the renderer host reads lh, locale, track
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
vi.mock("@utopia/native/reminders", () => ({ tell: (...a: unknown[]) => void m.told.push(a.slice(0, 2)) }));
const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
const { startVoice } = await import("../src/shell/voice");

beforeEach(() => { m.reply = []; m.glance = []; m.via = []; m.told = []; m.done = { ok: true, text: "Done" }; startVoice(); });

it("what is handed over for a Wear OS watch is the glance without a managed workspace's apps, and so is the car's: a file on this phone goes into its backup", () => {
  const [car, watch] = [m.glance.at(-1)!, m.watch.at(-1)!].map((j) => JSON.parse(j) as { apps: object[]; words: object }); expect(car!.apps).toEqual([]); expect(watch!.apps).toEqual([]); expect(watch!.words).toEqual(car!.words);
});
it("an app closed or opened by a manager: the car's screen and the watch are written at once, not at the next save", async () => {
  const had = m.glance.length; (await import("@utopia/net/rules")).rulesChanged(); expect(m.glance.length).toBeGreaterThan(had);
});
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
  it("leave one notification on the phone that opens the confirm screen, from the car and from the watch (AND-7)", async () => {
    await m.ask!({ id: "1", json: JSON.stringify({ do: "run", app: "water", action: "up", via: "car" }) });
    await m.wrist!({ id: "w1", do: "run", app: "water", action: "up" });
    expect(m.told).toEqual([]); // nothing to confirm
    const open = "voice/run?app=water&action=clear_log";
    m.done = { ok: true, text: "Confirm in Water log", open };
    await m.ask!({ id: "2", json: JSON.stringify({ do: "run", app: "water", action: "clear_log", via: "car" }) });
    expect(await m.wrist!({ id: "w2", do: "run", app: "water", action: "clear_log" })).toBe("Confirm in Water log");
    expect(m.told).toEqual([["Confirm in Water log", open], ["Confirm in Water log", open]]);
  });
  it("of a locked app, also while it is open, Siri and the car say no word of an entry", async () => {
    const { setShutCheck } = await import("@utopia/runtime/shut"); m.done = { ok: true, text: "Added Secret to Till" }; setShutCheck(() => false, (id) => id === "till");
    for (const app of ["till", "water"]) await m.ask!({ id: app, json: JSON.stringify({ do: "add", app, text: "Secret" }) });
    setShutCheck(() => false, () => false); expect(m.reply.map((r) => /Secret/.test(r[1]))).toEqual([false, true]);
  });
  it("of a managed workspace's app, Siri and the car say that it is done, and no word of an entry; of an own app as before", async () => {
    m.done = { ok: true, text: "Added Secret to Till" }; vi.mocked(workOf).mockImplementation((id) => id === "till");
    for (const app of ["till", "water"]) await m.ask!({ id: app, json: JSON.stringify({ do: "add", app, text: "Secret" }) });
    m.done = { ok: false, text: "Secret is gone" }; await m.ask!({ id: "no", json: JSON.stringify({ do: "run", app: "till", action: "up" }) });
    vi.mocked(workOf).mockImplementation(() => false);
    expect(m.reply.map(([, j]) => (JSON.parse(j) as { text: string }).text)).toEqual(["Done", "Added Secret to Till", "Open it to see"]);
  });
  it("a question nobody could answer there waits on the phone, from the car and from the watch", async () => {
    m.done = { ok: true, text: "waits", open: "chat?q=hi" };
    await m.ask!({ id: "1", json: JSON.stringify({ do: "say", text: "hi", via: "car" }) });
    expect(await m.wrist!({ id: "q1", do: "say", text: "hi" })).toBe("waits");
    await m.ask!({ id: "2", json: JSON.stringify({ do: "ask", text: "hi" }) }); // Siri opens it itself
    expect(m.told).toEqual([["waits", "chat?q=hi"], ["waits", "chat?q=hi"]]);
  });
  it("hands the car its words in the glance", () => {
    expect(JSON.parse(m.glance.at(-1)!).words).toMatchObject({ today: "<car.today>", confirm: "<car.confirm>", phone: "<car.phone>" });
  });
});
