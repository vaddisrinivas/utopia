// @vitest-environment jsdom
// iOS starts no JavaScript for a background run once Utopia is closed: the iPhone's words must not promise it, and what is overdue starts when Utopia is opened.
import { readFileSync } from "node:fs";
import { AppState, Platform } from "react-native";
import { afterEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
vi.doMock("@utopia/runtime/oauth", () => ({ signIn: vi.fn(), redirectUri: () => "" }));
const autoBackup = vi.fn(async () => true);
vi.doMock("@utopia/device/backups", async (actual) => ({ ...(await actual<object>()), autoBackup }));
const { startSchedules, whileOpen } = await import("@utopia/runner/schedule");
const { backup } = await import("../src/shell/sys/backup");
const { setPlan } = await import("@utopia/device/backups");

const was = Platform.OS, on = (os: string) => void ((Platform as { OS: string }).OS = os);
afterEach(() => (on(was), localStorage.clear()));
const note = () => String((backup.mount!() as { backup: { note: string } }).backup.note);
const IOS = /iPhone and iPad.*left open in the background/;

it("on an iPhone, Backup and the schedules' note say that they run while Utopia is open or left open", () => {
  on("ios"); expect(note()).toMatch(IOS); expect(note()).toMatch(/overdue starts soon after you open Utopia/); expect(whileOpen()).toMatch(/left open in the background, iPhone and iPad.*never once Utopia is closed/);
  setPlan({ every: "off" }); expect(note()).not.toMatch(IOS); setPlan({ every: "week" });
  on("android"); expect(note()).not.toMatch(/iPhone/); expect(whileOpen()).toMatch(/While it's closed, Android runs them/);
});

it("says so in every language", () => {
  const json = (f: string) => JSON.parse(readFileSync(f, "utf8")), dir = "src/shell/strings/words", all = JSON.stringify(json("apps/system/features.utopia.json"));
  on("ios"); const lines = [note().slice(note().indexOf("On iPhone")), ...whileOpen().split(/(?<=\.) (?=While|For)/).slice(0, 2), /"Background runs".*?"noteIos":"(.*?)"/.exec(all)![1]];
  for (const l of ["ar", "de", "es", "fr", "hi", "id", "ja", "kn", "mr", "pt", "ru", "ta", "te", "zh"]) for (const x of lines) { const said = json(`${dir}/${l}.json`)[x]; expect(said, `${l}: ${x}`).toBeTruthy(); expect(said).not.toBe(x); }
});

it("an automatic backup that is due is tried at once when Utopia opens, and each time it comes back in front", async () => {
  let back = (_: string) => {}; const spy = vi.spyOn(AppState, "addEventListener").mockImplementation(((_: string, f: typeof back) => ((back = f), { remove: () => {} })) as never);
  const stop = startSchedules(() => {});
  try {
    await vi.waitFor(() => expect(autoBackup).toHaveBeenCalledTimes(1));
    back("background"); back("active"); await vi.waitFor(() => expect(autoBackup).toHaveBeenCalledTimes(2));
  } finally { stop(); spy.mockRestore(); }
});
