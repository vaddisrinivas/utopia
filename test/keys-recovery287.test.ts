// @no-shell
// A recovery key 2.8.7 made ends with the first removal of a device: said before, said at the removal, and a new one made in the same step opens everything.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devicekeys as v287 } from "./fixtures/v287/sync.mjs";

const mem = new Map<string, string>();
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => mem.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? mem.set(n, v) : mem.delete(n)) }));
const { doubt, info, oldRecovery, recoveryBack, recovered, recoverWith, removeDevice, rooms, validRecovery, fileSpaces } = await import("@utopia/sync/devicesync");
const { sealedStore } = await import("@utopia/sync/sealed");
const { round } = await import("@utopia/sync/devicekeys"), { keep } = await import("@utopia/sync/devicesync");

let relay = "", server: Server;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-r287-"));
  // @ts-expect-error tsx-only script path
  server = (await import("../scripts/relay.mts")).relay;
  server.keepAliveTimeout = 0; // on a loaded Mac an idle connection closes just as the next request goes out on it, and tests make each request only once (test/setup/app.ts)
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

/** A Mac and a phone on 2.8.7 with a recovery key made there; then the Mac is on this version. */
async function start(code: string) {
  mem.clear();
  const c = { relay, code }, io = rooms(relay)!, box = () => { const k = { s: null as never, get: () => k.s, set: (s: never) => void (k.s = s) }; return k; }, mac = box(), phone = box();
  await v287.enable(mac, code, io, "Mac");
  await v287.round(phone, code, io, "Phone");
  const [ask] = await v287.requests(mac.s, io);
  await v287.approve(mac, io, ask!.id);
  await v287.round(phone, code, io, "Phone");
  const printed = await v287.addRecovery(mac, io);
  mem.set("devices", JSON.stringify(mac.s));
  expect(await round(keep, code, io, "Mac")).toBe("on");
  return { c, printed, phone: info(c).devices.find((d) => d.name === "Phone")!.id };
}

it("says before that the printout stops working, at the removal that it has ended, and the new key opens what is saved afterwards", async () => {
  const { c, printed, phone } = await start("recovery-287-new-key-aaaa"), files = new Map<string, string>(), NAME = "utopia-backup-2026-12-23-080000.json";
  const store = { name: "t", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t) } as never;
  expect(oldRecovery(c)).toMatch(/that printout stops working/);
  const done = await removeDevice(c, phone, undefined, undefined, true);
  expect(done.ended).toMatch(/earlier recovery key has ended/);
  expect(done.recovery).toMatch(/^([0-9a-f]{4}-){7}[0-9a-f]{4}$/);
  expect(validRecovery()).toBe(false); // it counts once it was typed back
  expect(await recoveryBack(c, done.recovery)).toBe(true);
  expect([validRecovery(), oldRecovery(c)]).toEqual([true, ""]);
  await sealedStore(store, fileSpaces(c.code)).write(NAME, "saved after the removal");
  mem.clear(); // every device lost
  await expect(recoverWith(relay, printed, "New")).rejects.toThrow(/has ended/);
  expect(mem.get("devices") ?? "").toBe("");
  expect(await recoverWith(relay, done.recovery, "New")).toBe(c.code);
  expect(await sealedStore(store, fileSpaces(c.code)).read(NAME)).toBe("saved after the removal");
});

it("asks before this device joins; without a yes nothing is on it, with one everything is back and it says what to do next", async () => {
  const { c, printed } = await start("recovery-287-asks-aaaa"), key = JSON.parse(mem.get("devices")!).key;
  mem.clear(); // every device lost
  await expect(recoverWith(relay, printed, "New", true)).rejects.toThrow(/can't confirm who wrote/); // a yes counts only for a question that was asked
  expect([mem.size, doubt()]).toEqual([0, true]);
  expect(await recoverWith(relay, printed, "New", true)).toBe(c.code);
  expect([JSON.parse(mem.get("devices")!).key, doubt()]).toEqual([key, false]);
  expect(recovered()).toMatch(/could not be checked.*Now make a new sync code, then a new recovery key/);
});

it("without a new key it still says that the old one has ended, and nothing opens with it", async () => {
  const { c, printed, phone } = await start("recovery-287-no-key-aaaa"), done = await removeDevice(c, phone);
  expect([done.recovery, validRecovery()]).toEqual(["", false]);
  expect(done.ended).not.toBe("");
  mem.clear();
  await expect(recoverWith(relay, printed, "New")).rejects.toThrow(/has ended/);
});

it("nothing is said where the key was made here or there is none", async () => {
  const { c, phone } = await start("recovery-287-again-aaaa");
  await removeDevice(c, phone, undefined, undefined, true);
  expect(oldRecovery(c)).toBe("");
});
