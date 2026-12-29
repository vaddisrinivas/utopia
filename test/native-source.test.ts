// The phones' and the Mac's own code can't run here: rules a fault was cured by are read from the sources.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const kt = (m: string, f: string) => readFileSync(`modules/utopia-${m}/android/src/main/java/expo/modules/utopia${m}/${f}.kt`, "utf8");
const swift = (f: string) => readFileSync(`modules/utopia-${f}.swift`, "utf8");

describe("Android", () => {
  it("rings an alarm whose time a restart or a new clock just went over, and changes the kept list one at a time", () => {
    const alarms = kt("device", "Alarms");
    expect(alarms).toMatch(/getLong\("at"\) < RINGS_FOR \}\s*old\.forEach\(all::remove\)\s*keep\(c, all\)\s*now\.forEach \{ ring\(c, it\) \}/);
    for (const f of ["set", "cancel", "name", "restore", "ring"]) expect(alarms).toContain(`@Synchronized fun ${f}(`);
  });
  it("says so when the letters for the watch are too big for the Data Layer, and keeps the one before", () => {
    expect(kt("watch", "UtopiaWatchModule")).toMatch(/req\.data\?\.size \?: 0\) > MOST\) \{\s*if \(before == null\) last\.remove\(key\) else last\[key\] = before\s*return@Function false/);
  });
  it("lets the app switcher show Utopia again when it reloads with a locked app in front", () => {
    expect(kt("device", "UtopiaDeviceModule")).toContain("OnDestroy { if (hidden) { hidden = false; recents() } }");
  });
  it("lets go of what it listens to when it reloads", () => {
    expect(kt("modes", "UtopiaModesModule")).toMatch(/OnDestroy \{ quiet\(\) \}[\s\S]*fun quiet\(\) \{[^\n]*unregisterReceiver/);
    expect(swift("modes/ios/UtopiaModesModule")).toMatch(/OnDestroy \{ self\.quiet\(\) \}[\s\S]*func quiet\(\) \{ observers\.forEach\(NotificationCenter\.default\.removeObserver\)/);
  });
});

it("the Mac's window outlives its closing: what was typed is saved after it", () => expect(readFileSync("desktop/mac/main.swift", "utf8")).toMatch(/window = NSWindow\([^\n]*\n\s*window\.isReleasedWhenClosed = false/));
it("Quit on Windows and Linux lets the page save what was typed first", () => expect(readFileSync("desktop/tauri/src/menu.rs", "utf8")).toMatch(/"quit" => \{[\s\S]*blur\?\.\(\)[\s\S]*from_secs\(1\)\); app\.exit\(0\)/));
it("the Apple Watch keeps a long answer from the network that is cut in the middle of a letter", () => expect(readFileSync("targets/watch/Runtime.swift", "utf8")).toContain("String(decoding: d.prefix(200_000), as: UTF8.self)"));
