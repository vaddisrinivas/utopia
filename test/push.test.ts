// Push from outside (N7), device side: the Expo-push-token registry kept in the synced snapshot (so the always-on runner learns
// every token), and registerPush() — phones only, needs an EAS project id. Loads the real device.ts with every Expo module mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "ios" as string }));
const notif = vi.hoisted(() => ({ perm: { granted: true }, asked: { granted: true }, token: "ExponentPushToken[abc]", gotPerm: 0, reqPerm: 0, gotToken: [] as unknown[] }));
const consts = vi.hoisted(() => ({ projectId: "proj-123" as string | undefined }));

vi.mock("../packages/runtime/runtime", () => ({ AppRuntime: class {} }));
vi.mock("react-native", () => ({ Platform: plat, AppState: { addEventListener: () => ({ remove() {} }) }, Share: {}, Linking: {}, Alert: {} }));
vi.mock("expo-constants", () => ({ default: { get expoConfig() { return { extra: { eas: { projectId: consts.projectId } } }; }, easConfig: null } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(async () => (notif.gotPerm++, notif.perm)),
  requestPermissionsAsync: vi.fn(async () => (notif.reqPerm++, notif.asked)),
  getExpoPushTokenAsync: vi.fn(async (o: unknown) => (notif.gotToken.push(o), { data: notif.token })),
}));
// expo-brightness/constants/device/keep-awake/localization/media-library/network/print resolve to test/stubs/native.ts (vitest.config). The rest device.ts imports but registerPush doesn't use:
vi.mock("expo-audio", () => ({}));
vi.mock("expo-battery", () => ({}));
vi.mock("expo-calendar/legacy", () => ({}));
vi.mock("expo-camera", () => ({}));
vi.mock("expo-clipboard", () => ({}));
vi.mock("expo-contacts/legacy", () => ({}));
vi.mock("expo-local-authentication", () => ({}));
vi.mock("expo-speech-recognition", () => ({}));
vi.mock("expo-document-picker", () => ({}));
vi.mock("expo-file-system", () => ({}));
vi.mock("expo-haptics", () => ({}));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-location", () => ({}));
vi.mock("expo-sensors", () => ({}));
vi.mock("expo-sharing", () => ({}));
vi.mock("expo-speech", () => ({}));
vi.mock("react-native-markdown-display", () => ({ MarkdownIt: () => ({}) }));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });

const { library, registerPush } = await import("../packages/device/device");
const reg = () => JSON.parse(store.get("utopia:push") ?? "{}") as Record<string, { platform: string; at: number }>;

beforeEach(() => {
  store.clear();
  plat.OS = "ios";
  Object.assign(notif, { perm: { granted: true }, asked: { granted: true }, token: "ExponentPushToken[abc]", gotPerm: 0, reqPerm: 0, gotToken: [] });
  consts.projectId = "proj-123";
});

describe("push token registry (library.push)", () => {
  it("remembers a token with its platform and time, and lists it", () => {
    vi.setSystemTime(new Date("2026-12-08T00:00:00Z"));
    library.push.remember("ExponentPushToken[a]", "ios");
    expect(library.push.tokens()).toEqual(["ExponentPushToken[a]"]);
    expect(reg()["ExponentPushToken[a]"]).toEqual({ platform: "ios", at: Date.parse("2026-12-08T00:00:00Z") });
    vi.useRealTimers();
  });

  it("re-remembering refreshes the time; a blank token is ignored", () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    library.push.remember("t", "android");
    vi.setSystemTime(new Date("2026-02-01T00:00:00Z"));
    library.push.remember("t", "android");
    library.push.remember("", "android");
    expect(Object.keys(reg())).toEqual(["t"]);
    expect(reg()["t"].at).toBe(Date.parse("2026-02-01T00:00:00Z"));
    vi.useRealTimers();
  });

  it("forgets a token (and ignores an unknown one)", () => {
    library.push.remember("a", "ios");
    library.push.remember("b", "ios");
    library.push.forget("missing");
    library.push.forget("a");
    expect(library.push.tokens()).toEqual(["b"]);
  });

  it("prunes tokens unseen for 90 days, on read and on take", () => {
    const old = Date.now() - 100 * 864e5;
    store.set("utopia:push", JSON.stringify({ stale: { platform: "ios", at: old }, fresh: { platform: "ios", at: Date.now() } }));
    expect(library.push.tokens()).toEqual(["fresh"]);
    library.push.take({ stale2: { platform: "ios", at: old }, keep: { platform: "ios", at: Date.now() } });
    expect(Object.keys(reg())).toEqual(["keep"]);
  });
});

describe("push in the snapshot (so it syncs to the runner)", () => {
  it("snapshot carries the registry, and only when non-empty", () => {
    expect(library.snapshot().push).toBeUndefined();
    library.push.remember("tok", "android");
    expect(library.snapshot().push).toEqual({ tok: expect.objectContaining({ platform: "android" }) });
  });

  it("apply() takes in a merged registry; a snapshot without one leaves ours", () => {
    library.push.remember("mine", "ios");
    library.apply({ ...library.snapshot(), push: { mine: { platform: "ios", at: Date.now() }, theirs: { platform: "android", at: Date.now() } } });
    expect(library.push.tokens().sort()).toEqual(["mine", "theirs"]);
    library.apply({ ...library.snapshot(), push: undefined }); // older Utopia
    expect(library.push.tokens().sort()).toEqual(["mine", "theirs"]);
  });
});

describe("registerPush()", () => {
  it("on a phone with a project id: gets the token and stores it", async () => {
    const r = await registerPush();
    expect(r).toEqual({ ok: true, token: "ExponentPushToken[abc]" });
    expect(notif.gotToken).toEqual([{ projectId: "proj-123" }]);
    expect(library.push.tokens()).toEqual(["ExponentPushToken[abc]"]);
  });

  it("asks for permission only when not already granted", async () => {
    notif.perm = { granted: false };
    notif.asked = { granted: true };
    await registerPush();
    expect(notif.reqPerm).toBe(1);
  });

  it("stops, storing nothing, when notifications are refused", async () => {
    notif.perm = { granted: false };
    notif.asked = { granted: false };
    const r = await registerPush();
    expect(r.ok).toBe(false);
    expect(r.why).toMatch(/notifications/i);
    expect(library.push.tokens()).toEqual([]);
  });

  it("is off on the web / Mac / Windows and needs no project id", async () => {
    for (const os of ["web", "macos", "windows"]) {
      plat.OS = os;
      const r = await registerPush();
      expect(r.ok).toBe(false);
      expect(r.why).toMatch(/phones only/i);
    }
    expect(notif.gotToken).toEqual([]);
  });

  it("says push is off when the build has no project id", async () => {
    consts.projectId = "";
    const r = await registerPush();
    expect(r).toEqual({ ok: false, why: expect.stringMatching(/project id/i) });
    expect(library.push.tokens()).toEqual([]);
  });
});
