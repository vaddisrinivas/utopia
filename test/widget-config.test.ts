// IOS1 (ADR 0097): expo-widgets 58 writes `DisplayRepresentation(title: <value.name>)` for each enum value; a value with `title` instead of `name` became `title: undefined` and broke the iOS widget target.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Param = { type: string; title?: string; values?: { value: string; name?: string }[] };
const app = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
const widgets: { name: string; ios?: { configuration?: { title?: string; parameters?: Record<string, Param> } } }[] = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-widgets")[1].widgets;

it("a notification on Android has the app's shape: with no icon named the system draws a white square", () => {
  const own = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-notifications")?.[1].icon, png = readFileSync(new URL(`../${own}`, import.meta.url));
  expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([96, 96, 6]); // colour type 6: with alpha, the only part Android draws
});

// Without its plugin the iPhone app has neither the background mode nor the task's name in Info.plist, and the system refuses every background run (packages/runner/background.ts).
it("an iPhone may run Utopia in the background", () => expect(app.expo.plugins).toContain("expo-background-task"));
// Expo starts JavaScript only when a scene connects: a run after iOS has ended Utopia has none (modules/utopia-device/ios/Background.swift).
it("an iPhone woken in the background starts the code itself: without a view, once, and only over a store it can read", () => {
  const read = (f: string) => readFileSync(new URL(`../modules/utopia-device/${f}`, import.meta.url), "utf8"), swift = read("ios/Background.swift");
  expect(JSON.parse(read("expo-module.config.json")).apple.appDelegateSubscribers).toContain("UtopiaBackgroundStart");
  expect(swift).toContain("var alone: Bool { !UIApplication.shared.connectedScenes.contains { $0 is UIWindowScene } }"); // CarPlay's scene has no view to wait for
  expect(swift).toContain("guard alone, readable, let factory, !UtopiaHasHost(factory) else { return }");
  expect(swift).toMatch(/didStartWithSuccess success: Bool\) \{\s+guard let factory, !UtopiaHasHost\(factory\) else \{ return \}\s+if alone \{ return UtopiaStartHost/); // opened by a person meanwhile: theirs
  expect(read("ios/UtopiaDevice.podspec")).toMatch(/source_files = '\*\*\/\*\.\{h,mm,swift\}'/);
});

describe("expo-widgets iOS config", () => {
  it("every enum parameter and value has a non-empty string title/name", () => {
    let slots = 0;
    for (const w of widgets) {
      const c = w.ios?.configuration;
      if (!c) continue;
      expect(typeof c.title === "string" && c.title.length > 0, `${w.name} configuration title`).toBe(true);
      for (const [k, p] of Object.entries(c.parameters ?? {})) {
        expect(typeof p.title === "string" && p.title.length > 0, `${w.name}.${k} title`).toBe(true);
        for (const v of p.values ?? []) {
          slots++;
          expect(typeof v.name === "string" && v.name.length > 0, `${w.name}.${k}.${v.value} name`).toBe(true);
        }
      }
    }
    expect(slots).toBeGreaterThanOrEqual(9);
  });
});

// The blank that JavaScript draws came after iOS had taken its picture, 2 times out of 3 (the Home button): the cover goes up in the very call that says a window stops being active.
it("keeps a locked app out of the iPhone's app switcher natively, on the switch that Android has", () => {
  const read = (f: string) => readFileSync(new URL(`../modules/utopia-device/ios/${f}`, import.meta.url), "utf8"), swift = read("Cover.swift"), module = read("UtopiaDeviceModule.swift");
  expect(module).toMatch(/Function\("recents"\) \{ \(hide: Bool\) in DispatchQueue\.main\.async \{ Cover\.hide\(hide\) \} \}/);
  expect(module).toMatch(/OnCreate \{[^}]*\}[^}]*Cover\.watch\(\)/);
  for (const [name, does] of [["willDeactivate", "put"], ["didActivate", "take"], ["didDisconnect", "take"]]) expect(swift).toMatch(new RegExp(`UIScene\\.${name}Notification, object: nil, queue: nil\\) \\{ note in MainActor\\.assumeIsolated \\{ ${does}\\(note\\.object\\) \\} \\}`)); // queue nil: at once, one cover for each window
  expect(swift).toMatch(/func put[^\n]*\n\s*guard on,/); // no locked app open: no cover
  expect(swift).not.toMatch(/makeKey|sendEvent|animate|main\.async/); // it takes no keyboard, tells JavaScript nothing (no second check) and doesn't fade in
});
