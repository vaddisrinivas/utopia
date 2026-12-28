// @vitest-environment jsdom
// The lock screen asks for Face ID by itself. Coming back to a locked app it said "It didn't open: try again." though nobody had tried: the check ran while the phone was going to sleep.
import { beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ passes: false, asked: 0, own: false, on: [] as ((s: string) => void)[], app: { currentState: "active" } as { currentState: string } }));
vi.mock("react-native", async (o) => ({ ...(await o<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove: () => undefined }) }, AppState: Object.assign(phone.app, { addEventListener: (_: string, f: (s: string) => void) => { phone.on.push(f); return { remove: () => void phone.on.splice(phone.on.indexOf(f), 1) }; } }) }));
vi.mock("@utopia/sync/applock", async (o) => ({ ...(await o<object>()), canCheck: async () => true, noKeyHere: () => false, unlock: async () => (phone.asked++, phone.passes) }));
vi.mock("@utopia/runtime/shut", async (o) => ({ ...(await o<object>()), needsCheck: () => phone.own }));
vi.mock("@utopia/device/ownLock", async () => { const { UserError } = await import("@utopia/util/say"); return { uncover: async () => { phone.asked++; if (!phone.passes) throw new UserError("{name} didn't open: the check didn't pass", { name: "Tiny" }); } }; });
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: {} }));
vi.doMock("expo-notifications", () => ({ setNotificationHandler: () => undefined }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { locked } = await import("../src/shell/sys/consent");
Object.assign((await import("react-native")).Platform, { OS: "ios" }); // after the shell has loaded: only the lock screen is to think so
library.install(parsePackage({ spec: "2", name: "Tiny", description: "A fixture", utopia: { id: "tiny" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "x" }] } }] }));
const errs = () => (locked.state!({ id: "tiny" }) as { err: { text: string }[] }).err.map((e) => e.text);
const become = (s: string) => { phone.app.currentState = s; [...phone.on].forEach((f) => f(s)); };
beforeEach(() => { locked.reset?.({}); Object.assign(phone, { passes: false, asked: 0, own: false }); become("active"); });

it.each([false, true])("a check that came by itself and didn't pass is no error; one asked for is (the app's own lock: %s)", async (own) => {
  phone.own = own;
  await locked.warm!({ id: "tiny" });
  expect([phone.asked, errs()]).toEqual([1, []]);
  await locked.ops!.unlock!({ id: "tiny" }, {});
  expect(errs()).toHaveLength(1);
});
it("locked as the phone goes to sleep: it asks when Utopia is back in front, not before", async () => {
  become("background");
  const done = locked.warm!({ id: "tiny" });
  await new Promise((r) => setTimeout(r, 5));
  expect(phone.asked).toBe(0);
  become("active");
  await done;
  expect(phone.asked).toBe(1);
});
it("a lock screen that was left asks for nothing", async () => {
  become("background");
  const done = locked.warm!({ id: "tiny" });
  await new Promise((r) => setTimeout(r, 5));
  locked.reset?.({});
  become("active");
  await done;
  expect(phone.asked).toBe(0);
});
