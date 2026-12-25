// @vitest-environment jsdom
// Sealed backups and the recovery key (ADR 0168): a file and a storage folder open with it on a new device without the relay, and an old seal is renewed.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: vi.fn() }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const box = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => box.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? box.set(n, v) : box.delete(n)) }));
const files = new Map<string, string>(), media = new Map<string, Uint8Array>();
const folder = { name: "t", list: async () => [...files.keys(), ...media.keys()], read: async (n: string) => files.get(n) ?? null, readBytes: async (n: string) => media.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), writeBytes: async (n: string, b: Uint8Array) => void media.set(n, b), remove: async (n: string) => void (files.delete(n), media.delete(n)), url: async () => "" };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));

const { library } = await import("@utopia/device/device");
const { backupText, needsKey, openWithKey, parseBackup, renewSeal } = await import("@utopia/device/backup");
const { backupTo, openTarget, readBackup, setPlan } = await import("@utopia/device/backups");
const { keep, loseAll } = await import("@utopia/sync/devicesync");
const { addRecovery, approve, enable, requests, revoke, round, typedBack } = await import("@utopia/sync/devicekeys");
const { pack, storeKeys, unpack } = await import("@utopia/sync/sealed");
const { sum } = await import("@utopia/sync/folder");
const { parsePackage } = await import("@utopia/runtime/package");
library.syncSoon = (() => undefined) as never;

const CODE = "keys-backup-code-1", cfg = { relay: "http://localhost:1", code: CODE };
const relay = (boxes = new Map<string, { rev: number; blob?: string }>()) => (s: { id: string }) => {
  const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
  return { get: async () => ({ ...b }), put: async (rev: number, blob: string) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
};
let io = relay();
const remove = async () => {
  let v: ReturnType<typeof keep.get> = null;
  await round({ get: () => v, set: (s) => { v = s; } }, CODE, io, "Lost");
  const { id } = (await requests(keep.get()!, io))[0]!;
  await approve(keep, io, id); await revoke(keep, io, id);
};
/** Every device is gone: a new one, with nothing but what was in storage. */
const newDevice = () => { box.clear(); localStorage.clear(); setPlan({ to: "folder" }); };
beforeEach(async () => {
  newDevice(); files.clear(); media.clear(); io = relay();
  box.set("sync", JSON.stringify(cfg));
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  await enable(keep, CODE, io, "Mac");
});
const rows = (b: { data: Record<string, unknown> }) => (b.data.habits as { habits: { name: string }[] }).habits.map((h) => h.name);

it("one sealed file opens with the recovery key alone; another key or none does not", async () => {
  expect(loseAll(cfg)).toContain("doesn't bring everything back");
  const text = await addRecovery(keep, io);
  expect(loseAll(cfg)).toContain("doesn't bring everything back");
  await typedBack(keep, io, text);
  expect(loseAll(cfg)).toBe("");
  const file = backupText(true);
  expect(file).not.toContain("Run");
  newDevice();
  expect(() => parseBackup(file)).toThrow("another sync code");
  expect(needsKey()).toBe(true);
  await expect(openWithKey("0000-0000")).rejects.toThrow("doesn't open");
  expect(rows(await openWithKey(text))).toEqual(["Run"]);
  expect(needsKey()).toBe(false);
});

it("a backup in storage opens with it too, under both seals", async () => {
  const text = await addRecovery(keep, io), name = await backupTo((await openTarget("folder"))!, backupText(true));
  newDevice();
  await expect(readBackup((await openTarget("folder"))!, name)).rejects.toThrow("another sync code");
  expect(rows(await openWithKey(text))).toEqual(["Run"]);
});

it("a backup without a recovery key says so and asks for none", () => {
  const file = backupText(true);
  newDevice();
  expect(() => parseBackup(file)).toThrow("another sync code");
  expect(needsKey()).toBe(false);
});

it("an inner seal under an ended key is renewed once, and what the removed device holds no longer opens it", async () => {
  const text = await addRecovery(keep, io), file = backupText(true);
  expect(renewSeal(file)).toBe(file);
  const before = keep.get()!;
  await remove();
  const next = renewSeal(file);
  expect(next).not.toBe(file);
  expect(rows(parseBackup(next))).toEqual(["Run"]);
  expect(renewSeal(next)).toBe(next);
  expect(renewSeal("plain")).toBe("plain");
  box.set("devices", JSON.stringify(before)); box.delete("fileKeys");
  expect(() => parseBackup(next)).toThrow("another sync code");
  newDevice();
  expect(() => parseBackup(next)).toThrow();
  expect(rows(await openWithKey(text))).toEqual(["Run"]);
});

it.each([true, false])("after a removal the storage's media and backups move to the current key by themselves; backups only with a recovery key (%s)", async (withKey) => {
  const bytes = new Uint8Array(300).fill(9), photo = `f-habits-${sum(bytes)}.png`;
  await library.syncFolder();
  if (withKey) await addRecovery(keep, io);
  const name = await backupTo((await openTarget("folder"))!, backupText(true));
  media.set(photo, pack(storeKeys(CODE)[0]!, photo, bytes));
  await remove();
  const now = storeKeys(CODE).slice(0, 1), opens = (n: string) => { try { return !!unpack(now, n, media.get(n) ?? files.get(n)!); } catch { return false; } };
  expect([opens(photo), opens(name)]).toEqual([false, false]);
  await library.syncFolder();
  expect([opens(photo), opens(name)]).toEqual([true, withKey]);
  expect([...files.keys(), ...media.keys()].filter((n) => n.startsWith("."))).toEqual([]);
  expect(rows(await readBackup((await openTarget("folder"))!, name))).toEqual(["Run"]);
});

it("a storage that only holds backups (no folder sync there): the next backup moves the older ones to the current key", async () => {
  await addRecovery(keep, io);
  const target = async () => (await openTarget("folder"))!, old = await backupTo(await target(), backupText(true), 10, new Date(2026, 10, 1));
  localStorage.setItem("utopia:folderAt", "1"); // folder sync is on, somewhere else
  await remove();
  await backupTo(await target(), backupText(true));
  const now = storeKeys(CODE).slice(0, 1);
  expect(() => unpack(now, old, files.get(old)!)).not.toThrow();
  expect(rows(await readBackup(await target(), old))).toEqual(["Run"]);
});
