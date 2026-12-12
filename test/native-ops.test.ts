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

const { natives, NATIVE } = await import("../packages/native/registry");
const { native } = await import("../packages/native/device");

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
