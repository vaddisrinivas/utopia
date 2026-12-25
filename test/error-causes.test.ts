// @vitest-environment jsdom
// AUDIT285-3, -13, -15, -16: each of these errors names its own cause.
import { describe, expect, it, vi } from "vitest";
import { make, pack, read } from "@utopia/runtime/session/invite";
import { syncFolder } from "@utopia/sync/folder";
import { keygen } from "@utopia/spec/sign";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
vi.mock("@utopia/device/device", async (orig) => ({ ...(await orig<typeof import("@utopia/device/device")>()), readPackage: async () => { throw new Error("The file is over 4096 KB"); } }));
const { parseBackup } = await import("@utopia/device/backup");
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/share");

const base = { secret: keygen().secret, session: "s1", app: "chess", role: "player" as const, transport: "turn" as const, relay: "http://relay" };

describe("an invite", () => {
  const { text, code, invite } = make(base);
  it("cut short or mistyped says so", () => {
    expect(() => read(text.slice(0, -6))).toThrow("part of it is missing or mistyped");
    expect(() => read(text.slice(0, 20))).toThrow("part of it is missing or mistyped");
  });
  it("changed after it was made says so", () => expect(() => read(pack(code, { ...invite, role: "owner" }))).toThrow("changed after it was made"));
});

it("a listed folder file that can't be read is not called still uploading", async () => {
  const store = { name: "test", list: async () => ["utopia.json"], read: async () => null, write: async () => undefined, remove: async () => undefined };
  await expect(syncFolder(store as never, { order: [], grants: {}, apps: {}, data: {} } as never, null)).rejects.toThrow("couldn't be read");
});

describe("a backup", () => {
  it("from a newer Utopia says to update", () => expect(() => parseBackup(JSON.stringify({ utopia: "backup", v: 99 }))).toThrow("newer Utopia"));
  it("cut short says it is damaged", () => expect(() => parseBackup('{"utopia":"backup","v":1,"apps":{')).toThrow("damaged or cut short"));
  it("that is something else stays 'not a backup'", () => expect(() => parseBackup("nope")).toThrow("isn't a Utopia backup"));
});

it("a shared app file that can't be added gives the reason, without calling it no app", async () => {
  const s = scope(["share"], true), p = { file: "file:///x/big.utopia.json", name: "big.utopia.json" };
  s.reset(p);
  await new Promise((r) => setTimeout(r, 0));
  expect((s.state(p).share as { note: { text: string }[] }).note[0].text).toBe("Couldn't add this app: The file is over 4096 KB");
});

it("a backup that can't be read is not called still uploading (it may be gone)", async () => {
  const { readBackup } = await import("@utopia/device/backups");
  const store = { name: "test", list: async () => [], read: async () => null, write: async () => undefined, remove: async () => undefined };
  await expect(readBackup(store as never, "utopia-backup-x.json")).rejects.toThrow("moved or deleted");
});
