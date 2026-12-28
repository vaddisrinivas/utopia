// Contract for every native op (device.ts's table): each op, called with mocked Expo modules in the browser build, gives the same
// result or error message, and the same permission (NATIVE, which package.ts gates on). Snapshotted on the table before any refactor.
import { describe, expect, it, vi } from "vitest";
// Every expo module device.ts touches is auto-mocked: any export is an async vi.fn that resolves undefined.
const auto = () => new Proxy({} as Record<string, unknown>, { get: (t, k) => (typeof k !== "string" || k === "then" ? undefined : (t[k] ??= vi.fn(async () => undefined))) });
vi.mock("expo-audio", () => auto());
vi.mock("expo-battery", () => auto());
vi.mock("expo-brightness", () => auto());
vi.mock("expo-device", () => auto());
vi.mock("expo-keep-awake", () => auto());
vi.mock("expo-localization", () => auto());
vi.mock("expo-media-library", () => auto());
vi.mock("expo-network", () => auto());
vi.mock("expo-print", () => auto());
vi.mock("expo-calendar/legacy", () => auto());
vi.mock("expo-camera", () => auto());
vi.mock("expo-clipboard", () => auto());
vi.mock("expo-constants", () => auto());
vi.mock("expo-contacts/legacy", () => auto());
vi.mock("expo-local-authentication", () => auto());
vi.mock("expo-speech-recognition", () => auto());
vi.mock("expo-document-picker", () => auto());
vi.mock("expo-file-system", () => auto());
vi.mock("expo-haptics", () => auto());
vi.mock("expo-image-picker", () => auto());
vi.mock("expo-location", () => auto());
vi.mock("expo-notifications", () => auto());
vi.mock("expo-sensors", () => auto());
vi.mock("expo-sharing", () => auto());
vi.mock("expo-speech", () => auto());
vi.mock("expo-modules-core", () => auto());

const { natives, NATIVE } = await import("@utopia/native/registry");
const { native } = await import("@utopia/native/device");

// Two argument shapes per op: none, and a full one (string and object forms both reach the ops).
const FULL = { text: "hi", uri: "https://example.com/a.png", url: "https://example.com/a.json", to: "a@example.com", phone: "+1 555 0100", title: "T", subject: "S", lat: 1.5, lng: 2.25, level: 50, count: 3, days: 1, back: 0, max: 5, id: "d1", event: "e", data: {}, type: "steps", on: true, write: "x", shake: 0, seconds: 5, keep: false, camera: false, a: 1 };
const outcome = async (kind: string, args: unknown) => {
  const hang = new Promise((done) => setTimeout(() => done("still running"), 400)); // ops that wait for a sensor or a tap (long enough for a slow, instrumented run)
  try {
    return { ok: await Promise.race([native(kind, args, "contract"), hang]) ?? null };
  } catch (e) {
    return { err: (e as Error).message.replace(/__vite_ssr_import_\d+__\./g, "") }; // module numbers shift when imports move
  }
};

describe("events", () => {
  it("a caller that asks for the most gets each repeating series once, so none is crowded out", async () => {
    const cal = await import("expo-calendar/legacy"), { Platform } = await import("react-native"), os = Platform.OS;
    (Platform as { OS: string }).OS = "ios";
    const day = (i: number) => new Date(Date.UTC(2027, 0, 1) + i * 864e5).toISOString();
    const showing = (id: string, i: number, rule?: object) => ({ id, title: id, startDate: day(i), endDate: day(i), recurrenceRule: rule ?? null });
    const list = [...["a", "b", "c"].flatMap((id) => Array.from({ length: 200 }, (_, i) => showing(id, i, { frequency: "daily" }))), showing("last", 364)];
    vi.mocked(cal.requestCalendarPermissionsAsync).mockResolvedValue({ status: "granted" } as never);
    vi.mocked(cal.getCalendarsAsync).mockResolvedValue([]);
    vi.mocked(cal.getEventsAsync).mockResolvedValue(list as never);
    const read = async (max: number) => ((await native("events", { days: 365, max }, "t")) as { id: string }[]).map((e) => e.id);
    expect(await read(500)).toEqual(["a", "b", "c", "last"]);
    expect(await read(4)).toEqual(["a", "b", "c", "a"]); // asked for a few showings: showings, as before
    vi.mocked(cal.requestCalendarPermissionsAsync).mockReset();
    (Platform as { OS: string }).OS = os;
  });
});

describe("what an op hands the system", () => {
  it("email: an address from a row adds no recipient and no text of its own", async () => {
    const { Linking } = await import("react-native"), open = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await native("email", { to: "a@example.com,b@example.org", subject: "Hi" }, "t"); await native("email", { to: "a@example.com?bcc=c@example.net&body=x" }, "t");
    expect(open.mock.calls.map((c) => c[0])).toEqual(["mailto:a@example.com,b@example.org?subject=Hi", "mailto:a@example.com%3Fbcc%3Dc@example.net%26body%3Dx?"]);
    open.mockRestore();
  });
  it("loop: one app's stop leaves another's playing", async () => {
    let why: unknown; const going = native("loop", { for: 60 }, "a").then((r) => (why = r));
    await new Promise((r) => setTimeout(r, 20)); await native("loop", { stop: true }, "b"); await new Promise((r) => setTimeout(r, 20));
    expect(why).toBeUndefined();
    await native("loop", { stop: true }, "a"); await going;
    expect(why).toMatchObject({ why: "stopped" });
  });
});

describe("native op contract", () => {
  it("every op: result or error, with no args and with a full set", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5); // random and clock-based ids (reminders) stay the same run to run
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    globalThis.fetch = vi.fn(async () => new Response('{"ok":true}', { headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    const out: Record<string, unknown> = {};
    for (const kind of natives.keys()) out[kind] = { none: await outcome(kind, undefined), full: await outcome(kind, FULL) };
    out.nope = await outcome("nope", {});
    expect(out).toMatchSnapshot();
  });
  it("permissions: NATIVE gives each op its permission (null: none)", () => {
    expect(Object.fromEntries(Object.entries(NATIVE).filter(([k]) => natives.has(k)))).toMatchSnapshot();
  });
});
