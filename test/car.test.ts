// Cars (ADR 0035): the manifest a car needs, which screens may never be marked distraction-optimized, and what the shell does with the car's word.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ car: undefined as (() => string) | undefined, cars: undefined as boolean | undefined }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => ({ car: () => native.car?.(), get carsOn() { return native.cars === undefined ? undefined : () => native.cars; }, setCars: (on: boolean) => void (native.cars = on), addListener: () => ({ remove: () => undefined }) }) })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web", select: (o: Record<string, unknown>) => o.web ?? o.default }, AppState: { addEventListener: () => ({ remove: () => undefined }) }, Text: "Text", View: "View", StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s }, Dimensions: { get: () => ({ width: 400, height: 800 }) }, PixelRatio: { get: () => 2, getFontScale: () => 1 } })) }));
const { readCar, carsAllowed, allowCars } = await import("@utopia/native/car");
const { carManifest } = createRequire(import.meta.url)("../plugins/car.js") as { carManifest: (m: unknown, cars?: boolean) => { manifest: Record<string, any> } }; // eslint-disable-line @typescript-eslint/no-explicit-any

const manifest = () => ({ manifest: { application: [{ $: {}, activity: [{ $: { "android:name": ".MainActivity" }, "intent-filter": [{ action: [{ $: { "android:name": "android.intent.action.MAIN" } }], category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }] }] }] }], "uses-feature": [{ $: { "android:name": "android.hardware.camera", "android:required": "true" } }] } });

describe("the car manifest", () => {
  const feats = (m: any) => (n: string) => m["uses-feature"].find((f: any) => f.$["android:name"] === n)?.$["android:required"]; // eslint-disable-line @typescript-eslint/no-explicit-any
  const categories = (m: any) => m.application[0].activity[0]["intent-filter"][0].category.map((c: any) => c.$["android:name"]); // eslint-disable-line @typescript-eslint/no-explicit-any
  it("by default is no game and on no car launcher, and still lets a car without a camera or an orientation install it", () => {
    const m = carManifest(manifest()).manifest;
    expect(m.application[0].$["android:appCategory"]).toBeUndefined();
    expect(categories(m)).toEqual(["android.intent.category.LAUNCHER"]);
    expect(m.application[0].activity).toHaveLength(1);
    expect(m.application[0].service).toBeUndefined();
    for (const f of ["android.hardware.type.automotive", "android.hardware.camera", "android.hardware.screen.portrait", "android.hardware.screen.landscape"]) expect(feats(m)(f), f).toBe("false");
  });
  it("with the build flag is a parked game app on the car launcher, with the car services on", () => {
    const m = carManifest(manifest(), true).manifest;
    expect(m.application[0].$["android:appCategory"]).toBe("game");
    expect(categories(m)).toContain("android.intent.category.CAR_LAUNCHER");
    expect(m.application[0].service.map((s: any) => [s.$["android:name"].split(".").pop(), s.$["android:enabled"]])).toEqual([["UtopiaCar", "true"], ["UtopiaMedia", "true"]]); // eslint-disable-line @typescript-eslint/no-explicit-any
  });
  it("is the same when run twice", () => {
    for (const cars of [false, true]) expect(carManifest(carManifest(manifest(), cars), cars)).toEqual(carManifest(manifest(), cars));
  });
  it("never marks a screen of ours distraction-optimized: only the Car App Library's own, and only in a build that asks", () => {
    expect(readFileSync("modules/utopia-voice/android/src/main/AndroidManifest.xml", "utf8")).not.toContain("distractionOptimized");
    const marked = (cars: boolean) => carManifest(manifest(), cars).manifest.application[0].activity.filter((a: any) => JSON.stringify(a).includes("distractionOptimized")).map((a: any) => a.$["android:name"]); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(marked(false)).toEqual([]);
    expect(marked(true)).toEqual(["androidx.car.app.activity.CarAppActivity"]);
    expect(readFileSync("modules/utopia-voice/android/build.gradle", "utf8")).toMatch(/if \(System\.getenv\("UTOPIA_CARS"\) == "1"\) implementation "androidx\.car\.app:app-automotive/);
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
  it("has a use-in-cars switch only where the module can flip it", () => {
    expect(carsAllowed()).toBeUndefined();
    native.cars = false;
    expect(carsAllowed()).toBe(false);
    allowCars(true);
    expect(carsAllowed()).toBe(true);
  });
  it("the lock is wired above the shell with no way past it", () => {
    const layout = readFileSync("src/app/_layout.tsx", "utf8"), lock = readFileSync("apps/system/car.utopia.json", "utf8"); // the lock is a system app of plain text
    expect(layout).toMatch(/restricted \? <View[^>]*><SysApp id="car" \/><\/View> : <Shell/);
    expect(lock).not.toMatch(/Button|"action"|TextField/);
  });
});
