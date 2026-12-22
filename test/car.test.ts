// Cars (ADR 0035): the manifest a car needs, which screens may never be marked distraction-optimized, and what the shell does with the car's word.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ car: undefined as (() => string) | undefined }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => ({ car: () => native.car?.(), addListener: () => ({ remove: () => undefined }) }) })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web", select: (o: Record<string, unknown>) => o.web ?? o.default }, AppState: { addEventListener: () => ({ remove: () => undefined }) }, Text: "Text", View: "View", StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s }, Dimensions: { get: () => ({ width: 400, height: 800 }) }, PixelRatio: { get: () => 2, getFontScale: () => 1 } })) }));
const { readCar } = await import("@utopia/native/car");
const { carManifest } = createRequire(import.meta.url)("../plugins/car.js") as { carManifest: (m: unknown) => { manifest: Record<string, any> } }; // eslint-disable-line @typescript-eslint/no-explicit-any

const manifest = () => ({ manifest: { application: [{ $: {}, activity: [{ $: { "android:name": ".MainActivity" }, "intent-filter": [{ action: [{ $: { "android:name": "android.intent.action.MAIN" } }], category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }] }] }] }], "uses-feature": [{ $: { "android:name": "android.hardware.camera", "android:required": "true" } }] } });

describe("the car manifest", () => {
  it("makes Utopia a parked game app on the car launcher, and lets a car without a camera or an orientation install it", () => {
    const m = carManifest(manifest()).manifest, feat = (n: string) => m["uses-feature"].find((f: any) => f.$["android:name"] === n)?.$["android:required"]; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(m.application[0].$["android:appCategory"]).toBe("game");
    expect(m.application[0].activity[0]["intent-filter"][0].category.map((c: any) => c.$["android:name"])).toContain("android.intent.category.CAR_LAUNCHER"); // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const f of ["android.hardware.type.automotive", "android.hardware.camera", "android.hardware.screen.portrait", "android.hardware.screen.landscape"]) expect(feat(f), f).toBe("false");
  });
  it("is the same when run twice", () => {
    const once = carManifest(manifest()), twice = carManifest(carManifest(manifest()));
    expect(twice).toEqual(once);
  });
  it("never marks a screen of ours distraction-optimized: only the Car App Library's own, and nothing here adds it", () => {
    const text = readFileSync("modules/utopia-voice/android/src/main/AndroidManifest.xml", "utf8") + readFileSync("plugins/car.js", "utf8");
    const marked = [...text.matchAll(/<activity android:name="([^"]+)"[^>]*>\s*<meta-data android:name="distractionOptimized"/g)].map((x) => x[1]);
    expect(marked).toEqual(["androidx.car.app.activity.CarAppActivity"]);
    expect(text.match(/distractionOptimized/g)).toHaveLength(1);
  });
  it("declares media, messaging and templates to Android Auto, and the saved places category", () => {
    const desc = readFileSync("modules/utopia-voice/android/src/main/res/xml/automotive_app_desc.xml", "utf8"), man = readFileSync("modules/utopia-voice/android/src/main/AndroidManifest.xml", "utf8");
    for (const u of ["template", "media", "notification"]) expect(desc).toContain(`<uses name="${u}" />`);
    expect(man).toContain("androidx.car.app.category.POI");
    expect(man).toContain("android.media.browse.MediaBrowserService");
  });
});

describe("the car's word", () => {
  it("is 'not a car' with no native module, or one that answers badly", () => {
    native.car = undefined;
    expect(readCar()).toEqual({ car: false, restricted: false, passenger: false });
    native.car = () => "nonsense";
    expect(readCar()).toEqual({ car: false, restricted: false, passenger: false });
  });
  it("carries what the car says: restricted, and whether the screen is a passenger's", () => {
    native.car = () => JSON.stringify({ car: true, restricted: true, passenger: false });
    expect(readCar()).toEqual({ car: true, restricted: true, passenger: false });
    native.car = () => JSON.stringify({ car: true, restricted: false, passenger: true });
    expect(readCar()).toMatchObject({ restricted: false, passenger: true });
  });
  it("the lock is wired above the shell with no way past it", () => {
    const layout = readFileSync("src/app/_layout.tsx", "utf8"), lock = readFileSync("apps/system/car.utopia.json", "utf8"); // the lock is a system app of plain text
    expect(layout).toMatch(/restricted \? <View[^>]*><SysApp id="car" \/><\/View> : <Shell/);
    expect(lock).not.toMatch(/Button|"action"|TextField/);
  });
});
