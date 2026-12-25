// Keys after a removal (ADR 0168): what was sealed under an earlier key opens for good, and what a removed device can open.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } });
const stuck = vi.hoisted(() => ({ on: false }));
vi.mock("@utopia/net/secrets", async (orig) => { const o = await orig<typeof import("@utopia/net/secrets")>(); return { ...o, setSecret: (n: Parameters<typeof o.setSecret>[0], v: string) => (stuck.on && n === "fileKeys" ? undefined : o.setSecret(n, v)) }; });
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
const { addRecovery, answer, approve, confirm, contentKeys, enable, matchFor, recover, requests, revoke, round } = await import("@utopia/sync/devicekeys");
const { eraseKeys, fileSpaces, keep: mine, takeNote } = await import("@utopia/sync/devicesync");
const { homeStore, sealedStore, storeNote } = await import("@utopia/sync/sealed");
const { secret, setSecret } = await import("@utopia/net/secrets");
type Keep = import("@utopia/sync/devicekeys").Keep;
type State = import("@utopia/sync/devicekeys").State;
type Rooms = import("@utopia/sync/devicekeys").Rooms;

const CODE = "keys-after-removal-1";
const relay = (boxes = new Map<string, { rev: number; blob?: string }>()): Rooms => {
  return (s) => {
    const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
    return { get: async () => ({ rev: b.rev, blob: b.blob }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
  };
};
/** The person at `k` says yes to what waits there. */
const yes = (k: Keep) => { expect(k.get()!.ask?.length).toBeGreaterThan(0); for (const q of k.get()!.ask!) answer(k, q.by, true, q.outs); };
const other = (): Keep & { st: State | null } => ({ st: null, get() { return this.st; }, set(s) { this.st = s; } });
const join = async (a: Keep, b: Keep, io: Rooms, name: string) => {
  await round(b, CODE, io, name);
  const ask = (await requests(a.get()!, io)).find((r) => r.name === name)!;
  await approve(a, io, ask.id);
  await round(b, CODE, io, name);
  confirm(b, matchFor(a.get()!, ask.id));
  await round(b, CODE, io, name);
  return ask.id;
};
const files = new Map<string, string>(), NAME = "utopia-backup-2026-12-01-080000.json";
const store = { name: "t", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t) } as never;
const put = (t: string) => sealedStore(store, fileSpaces(CODE)).write(NAME, t);
const get = () => sealedStore(store, fileSpaces(CODE)).read(NAME).catch(() => null);

beforeEach(() => { mem.clear(); files.clear(); stuck.on = false; setSecret("devices", ""); setSecret("fileKeys", ""); });

describe("a file sealed under an earlier key", () => {
  it("opens after nine removals", async () => {
    const io = relay();
    await enable(mine, CODE, io, "Mac");
    await put("old");
    for (let i = 0; i < 9; i++) {
      await revoke(mine, io, await join(mine, other(), io, `Phone ${i}`));
      if (i === 7) expect(await get()).toBe("old");
    }
    expect(await get()).toBe("old");
  });

  it("opens on the device that sealed it after that device was removed", async () => {
    const io = relay(), mac = other();
    await enable(mac, CODE, io, "Mac");
    const id = await join(mac, mine, io, "Phone");
    await put("mine");
    expect(await get()).toBe("mine");
    await revoke(mac, io, id);
    expect(await round(mine, CODE, io, "Phone")).toBe("revoked");
    expect(await get()).toBe("mine");
  });

  it("opens after this device moved to another sync code and back", async () => {
    const io = relay();
    await enable(mine, CODE, io, "Mac");
    await put("mine");
    await round(mine, "another-code-entirely", io, "Mac");
    expect(await get()).toBe("mine");
  });

  it("opens after nine removals with a changed sync code in between", async () => {
    const io = relay(), tab = other(), at = (n: number) => `utopia-backup-2026-12-0${n}-080000.json`;
    const write = (n: number) => sealedStore(store, fileSpaces(CODE)).write(at(n), `day ${n}`), read = (n: number) => sealedStore(store, fileSpaces(CODE)).read(at(n)).catch(() => null);
    await enable(mine, CODE, io, "Mac");
    await join(mine, tab, io, "Tab");
    await write(1);
    for (let i = 0; i < 4; i++) await revoke(mine, io, await join(mine, other(), io, `Phone ${i}`));
    await write(2);
    await round(mine, "another-code-entirely", io, "Mac");
    expect([await read(1), await read(2)]).toEqual(["day 1", "day 2"]);
    await round(tab, CODE, io, "Tab"); yes(tab); await round(tab, CODE, io, "Tab");
    for (let i = 4; i < 9; i++) await revoke(tab, io, await join(tab, other(), io, `Phone ${i}`));
    await join(tab, mine, io, "Mac again");
    await write(3);
    expect([await read(1), await read(2), await read(3)]).toEqual(["day 1", "day 2", "day 3"]);
    expect([...keysOf(mine)].sort()).toEqual([...keysOf(tab)].sort());
  });
});

const keysOf = (k: Keep) => contentKeys(k.get(), CODE).map((x) => Buffer.from(x).toString("hex"));

describe("the earlier keys travel", () => {
  it("to a device that was off for twelve removals", async () => {
    const io = relay(), away = other();
    await enable(mine, CODE, io, "Mac");
    await join(mine, away, io, "Away");
    const first = keysOf(away)[0];
    for (let i = 0; i < 12; i++) await revoke(mine, io, await join(mine, other(), io, `Phone ${i}`));
    await round(away, CODE, io, "Away"); yes(away);
    expect(await round(away, CODE, io, "Away")).toBe("on");
    expect([...keysOf(away)].sort()).toEqual([...keysOf(mine)].sort());
    expect(keysOf(away)[0]).toBe(keysOf(mine)[0]); // the one to write with
    expect(keysOf(away)).toHaveLength(13);
    expect(keysOf(away)).toContain(first);
  });

  it("with the recovery key, when the relay lost the device list", async () => {
    const boxes = new Map<string, { rev: number; blob?: string }>(), io = relay(boxes), found = other();
    await enable(mine, CODE, io, "Mac");
    const text = await addRecovery(mine, io);
    for (let i = 0; i < 10; i++) await revoke(mine, io, await join(mine, other(), io, `Phone ${i}`));
    const had = keysOf(mine);
    boxes.delete([...boxes.keys()][0]); // the list itself: the first thing turning device keys on made
    expect(await recover(found, text, io, "New", Date.now(), true)).toBe(CODE);
    expect(keysOf(found)).toEqual(had);
  });
});

it("a device that can't store an earlier key keeps its state as it was", async () => {
  const io = relay(), mac = other();
  await enable(mac, CODE, io, "Mac");
  await join(mac, mine, io, "Phone");
  await revoke(mac, io, await join(mac, other(), io, "Lost"));
  await round(mine, CODE, io, "Phone"); yes(mine);
  const was = secret("devices");
  stuck.on = true;
  await expect(round(mine, CODE, io, "Phone")).rejects.toThrow("Couldn't keep a copy");
  expect(secret("devices")).toBe(was);
});

it("an erased device opens nothing any more", async () => {
  await enable(mine, CODE, relay(), "Mac");
  await put("old");
  eraseKeys();
  expect(secret("devices") + secret("fileKeys")).toBe("");
  expect(await get()).toBeNull();
});

it("storage opens with the recovery key alone, without the relay", async () => {
  const io = relay();
  await enable(mine, CODE, io, "Mac");
  await put("old");
  const text = await addRecovery(mine, io);
  await revoke(mine, io, await join(mine, other(), io, "Lost"));
  await homeStore(store, CODE);
  mem.clear(); setSecret("devices", ""); setSecret("fileKeys", ""); // every device is gone, and the relay with them
  expect(await get()).toBeNull();
  const note = await storeNote(store);
  expect(note).toMatch(/^[0-9a-f]+$/);
  expect(takeNote("0000-0000-0000-0000-0000-0000-0000-0000", note)).toBe("");
  expect(await get()).toBeNull();
  expect(takeNote(text, note)).toBe(CODE);
  expect(await get()).toBe("old");
});
