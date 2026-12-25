// @vitest-environment jsdom
// A link from outside cannot climb out of /app/ with dot segments, and /share never installs an app file fetched from another site.
import { expect, it, vi } from "vitest";

const read = vi.fn(async () => ({})), on: { reset?: (p: Record<string, string>) => void } = {};
vi.mock("@utopia/native/storage", () => ({}));
vi.mock("@utopia/device/device", () => ({ library: {}, readPackage: read }));
vi.mock("@utopia/device/home", () => ({ isAppFile: () => true, drop: vi.fn(), dropTargets: () => [] }));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("react-native", async (orig) => ({ TVFocusGuideView: undefined, ...(await orig<object>()) }));
vi.mock("../src/shell/incoming", () => ({ take: vi.fn() }));
vi.mock("../src/shell/capabilities", () => ({ ops: vi.fn(), system: vi.fn(), provide: (_n: string, _a: string, _r: unknown, o: typeof on) => Object.assign(on, o) }));
vi.mock("../src/shell/sys/kit", () => ({ lazyApp: () => ({}), tile: () => ({}) }));

it("refuses dot segments and encoded separators, and does not let an encoded id or a double slash install", async () => {
  localStorage.setItem("utopia:apps", '["habits"]');
  const { redirectSystemPath: to } = await import("../src/app/+native-intent");
  for (const path of ["https://x.test/app/../../settings", "https://x.test/app/habits/../my-day", "https://x.test/x/%2e%2e/app/my-day", "https://x.test/app/%2E./settings", "https://x.test/app/..%2f..%2fsettings", "https://x.test/app/..\\..\\settings", "utopia://app/./habits"]) expect(to({ path }), path).toBe("/");
  expect(to({ path: "https://x.test//app/my-day" })).toBe("/discover?q=my-day");
  expect(to({ path: "utopia://app/%6dy-day" })).toBe("/discover?q=%6dy-day");
  for (const path of ["utopia://run/habits/add?text=a/../b", "https://x.test/open#zab/../cd", "utopia://docs/a.b/c"]) expect(to({ path })).toBe(path);
});

it("/share reads an app file from this device or this site only", async () => {
  await import("../src/shell/sys/share");
  const open = (file: string) => on.reset!({ file, name: "a.utopia.json" });
  for (const f of ["https://evil.test/a.utopia.json", "//evil.test/a.utopia.json", " https://evil.test/a.utopia.json"]) open(f);
  expect(read).not.toHaveBeenCalled();
  for (const f of ["file:///d/a.utopia.json", "content://d/a", "blob:x", `${location.origin}/shared/1/a.utopia.json`]) open(f);
  expect(read).toHaveBeenCalledTimes(4);
});
