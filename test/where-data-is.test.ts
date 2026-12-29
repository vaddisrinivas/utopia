// @vitest-environment jsdom
// Settings › Sync answers "where is my data": on this device or uploaded, the last sync, the last backup, and what a backup leaves out. Only what is known is said.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => true } }));
const { SYSTEM } = await import("../src/shell/sys");
const { t } = await import("../src/shell/strings");
const { parsePackage } = await import("@utopia/runtime/package");
const { fileName, sum } = await import("@utopia/sync/folder");
const { library } = await import("@utopia/device/device");

type Said = { headline: string; lines: { text: string }[]; backup: { text: string }[] };
const screen = () => SYSTEM.sync!.state!({}) as unknown as Said;

it("says where the data is, the last sync, the last backup and what one leaves out, and never more than is known", () => {
  localStorage.clear();
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  expect(screen()).toMatchObject({ headline: "Saved on this device", backup: [{ text: "No backup yet" }] }); // nothing left out: no second line
  expect(screen().lines[0]!.text).toBe("Last success: never");
  library.save("habits", { habits: [{ id: "a", name: "Run", photo: `media:${fileName("habits", sum(new Uint8Array([1])), "jpg")}` }] });
  localStorage.setItem("utopia:autoBackup", JSON.stringify({ last: { at: 1e12, to: "Dropbox" }, fail: { at: 2e12, msg: "The folder is gone" } }));
  const [last, out, ...rest] = screen().backup.map((x) => x.text);
  expect(last).toMatch(/^Last backup .* to Dropbox · The automatic backup failed: The folder is gone · Not checked yet/); // made, but nobody read it back: not "verified"
  expect(out).toContain(t("backup.notIn", { what: "1 picture" })); expect(rest).toEqual([]);
});
it("the screen shows those lines and leads to Backup", () => {
  const sys = SYSTEM.sync!; expect(JSON.stringify(sys.app)).toContain("/$sys/sync/backup");
  expect(parsePackage(sys.app, true).utopia.actions!.backup).toEqual([expect.objectContaining({ native: "sys.nav.go", args: { to: "/settings/backup" } })]);
});
