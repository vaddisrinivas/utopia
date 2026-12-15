// @vitest-environment jsdom
// T12 · Child apps on the device's own launcher (packages/device/solo.ts + packages/device/device.ts):
// the per-device pick of which apps show as their own, the per-app PWA manifest and Android/Mac specs, the ?solo=1 routing,
// and what addToLauncher does on the web (installs the app as its own PWA) and hands back as steps elsewhere.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "../packages/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });

const { library, addToLauncher } = await import("../packages/device/device");
const solo = await import("../packages/device/solo");
const { androidShortcut, childLink, childManifest, childManifestUrl, childScope, childStart, children, childLive, isChild, macChild, openChild, setChild, soloApp, stopSolo, wantsSolo } = solo;

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const habits = load("habits"), notes = load("notes");

beforeEach(() => {
  disk.clear();
  vi.clearAllMocks();
  [habits, notes].forEach((p) => (library.install(p), library.grant(p.utopia.id)));
});
afterEach(() => stopSolo());

describe("the per-device child list", () => {
  it("adds, removes, dedupes, persists, tells the shell, and is empty storage when none", () => {
    const told = vi.fn(), off = solo.onSolo(told);
    expect(children()).toEqual([]);
    setChild("habits", true);
    expect(children()).toEqual(["habits"]);
    expect(isChild("habits")).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    setChild("habits", true); // already there: no change, no redraw
    expect(children()).toEqual(["habits"]);
    expect(told).toHaveBeenCalledTimes(1);
    setChild("notes", true);
    expect(children()).toEqual(["notes", "habits"]);
    setChild("habits", false);
    expect(children()).toEqual(["notes"]);
    setChild("notes", false);
    expect(children()).toEqual([]);
    expect(disk.has("utopia:children")).toBe(false); // cleared, not left as "[]"
    off();
  });
  it("childLive keeps only installed apps", () => {
    setChild("habits", true);
    setChild("gone", true);
    expect(childLive(library.get)).toEqual(["gone", "habits"].filter((id) => library.get(id)));
    expect(childLive(library.get)).toEqual(["habits"]);
  });
  it("ignores a broken saved value", () => {
    disk.set("utopia:children", "{nope");
    expect(children()).toEqual([]);
    disk.set("utopia:children", JSON.stringify(["ok", 7, null]));
    expect(children()).toEqual(["ok"]);
  });
});

describe("the per-app PWA manifest and launcher specs", () => {
  const s = { app: "habits", name: "Habits", icon: "🔥", color: "#f59e0b" };
  const icons = [{ src: "data:image/png;base64,AA", sizes: "192x192", type: "image/png", purpose: "any" }];
  it("gives each app its own id and scope, so it installs beside Utopia rather than replacing it", () => {
    const m = childManifest(s, "https://example.test/", icons);
    expect(m).toMatchObject({
      name: "Habits", short_name: "Habits", id: "https://example.test/app/habits/", scope: "https://example.test/app/habits/",
      start_url: "https://example.test/app/habits/?solo=1", display: "standalone", theme_color: "#f59e0b", icons,
    });
    // distinct id from Utopia's own (soloManifest uses the root id): the two install as two apps
    expect(m.id).not.toBe(solo.soloManifest(s, "https://example.test/", icons).id);
  });
  it("encodes the id in the scope, start_url and manifest url", () => {
    expect(childScope("https://x.test/u/", "a b")).toBe("https://x.test/u/app/a%20b/");
    expect(childStart("https://x.test/u/", "a b")).toBe("https://x.test/u/app/a%20b/?solo=1");
    expect(childManifestUrl("https://x.test/u/", "a b")).toBe("https://x.test/u/app/a%20b/manifest.webmanifest");
  });
  it("the Android shortcut and Mac app carry the app's name and a solo deep link", () => {
    expect(childLink("habits")).toBe("utopia://app/habits?solo=1");
    expect(androidShortcut(s)).toEqual({ id: "habits", label: "Habits", url: "utopia://app/habits?solo=1" });
    expect(macChild(s)).toEqual({ name: "Habits", bundleId: "dev.utopia.child.habits", url: "utopia://app/habits?solo=1" });
    expect(macChild({ ...s, app: "My Cool App" }).bundleId).toBe("dev.utopia.child.my-cool-app");
  });
});

describe("?solo=1 routing reuses the solo switch", () => {
  it("wantsSolo reads the query flag", () => {
    for (const v of ["1", "true", 1, true]) expect(wantsSolo(v)).toBe(true);
    for (const v of ["0", "", undefined, null, "no"]) expect(wantsSolo(v)).toBe(false);
  });
  it("openChild shows Utopia as the launched app, and is a no-op without one", () => {
    expect(soloApp()).toBeNull();
    openChild(library.get("habits"));
    expect(soloApp()).toBe("habits");
    openChild(null);
    expect(soloApp()).toBe("habits"); // unchanged
  });
});

describe("addToLauncher on the web installs the app as its own PWA", () => {
  const put = vi.fn();
  beforeEach(() => {
    put.mockClear();
    Object.defineProperty(globalThis, "caches", { configurable: true, value: { open: vi.fn(async () => ({ put })) } });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, fillText() {}, beginPath() {}, roundRect() {}, fill() {} } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA");
    document.head.innerHTML = '<link rel="manifest" href="/manifest.webmanifest">';
  });
  afterEach(() => vi.restoreAllMocks());

  it("stores a per-app manifest, points the page's manifest link at it, and returns the Install steps", async () => {
    const r = await addToLauncher(habits);
    const root = `${location.origin}/`, url = childManifestUrl(root, "habits");
    expect(put).toHaveBeenCalledTimes(1);
    const [req, res] = put.mock.calls[0];
    expect(req).toBe(url);
    const body = JSON.parse(await res.text());
    expect(body).toMatchObject({ id: childScope(root, "habits"), start_url: childStart(root, "habits") });
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe(url);
    expect(r.done).toBe(false);
    expect(r.title).toMatch(/Install Habits/);
    expect(r.steps?.join(" ")).toMatch(/Add to Home Screen|Install/);
  });
});
