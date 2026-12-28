// Keys after a removal (ADR 0168): what was sealed under an earlier key opens for good, and what a removed device can open.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } });
const stuck = vi.hoisted(() => ({ on: false }));
vi.mock("@utopia/net/secrets", async (orig) => { const o = await orig<typeof import("@utopia/net/secrets")>(); return { ...o, setSecret: (n: Parameters<typeof o.setSecret>[0], v: string) => (stuck.on && n === "fileKeys" ? undefined : o.setSecret(n, v)) }; });
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
const { addRecovery, answer, answerFor, approve, confirm, contentKeys, enable, listOf, matchFor, recover, requests, revoke, round, typedBack } = await import("@utopia/sync/devicekeys");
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
const onList = (k: Keep) => [...listOf(k.get()!).keys()].sort();
const files = new Map<string, string>(), NAME = "utopia-backup-2026-12-01-080000.json";
const store = { name: "t", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t) } as never;
const put = (t: string) => sealedStore(store, fileSpaces(CODE)).write(NAME, t);
const get = () => sealedStore(store, fileSpaces(CODE)).read(NAME).catch(() => null);

beforeEach(() => { mem.clear(); files.clear(); stuck.on = false; setSecret("devices", ""); setSecret("fileKeys", ""); });

describe("a removal while a round is on its way", () => {
  it("stands: the round that began before it doesn't bring the old key back or ask this device about its own removal", async () => {
    const io = relay(), a = other();
    await enable(a, CODE, io, "Mac");
    const id = await join(a, other(), io, "Phone");
    let go = () => {}, first = true;
    const gate = new Promise<void>((ok) => (go = ok)), slow: Rooms = (s) => ({ ...io(s), get: async () => { if (first) { first = false; await gate; } return io(s).get(); } });
    const going = round(a, CODE, slow, "Mac");
    await revoke(a, io, id);
    const key = a.st!.key;
    go();
    expect(await going).toBe("on");
    expect(a.st!.key).toBe(key);
    expect(a.st!.ask).toBeUndefined();
  });
  it("two at once both stand, and this device is never asked about its own", async () => {
    for (let steps = 0; steps < 60; steps += 3) {
      const io = relay(), a = other(), b = other(), c = other(), d = other();
      await enable(a, CODE, io, "Mac");
      const B = await join(a, b, io, "B"), C = await join(a, c, io, "C"), D = await join(a, d, io, "D");
      const one = revoke(a, io, B);
      for (let i = 0; i < steps; i++) await Promise.resolve();
      await Promise.all([one, revoke(a, io, C)]);
      expect(await round(a, CODE, io, "Mac"), `${steps} steps apart`).toBe("on");
      expect(onList(a), `${steps} steps apart`).toEqual([a.st!.id, D].sort());
      await round(d, CODE, io, "D"); yes(d); await round(d, CODE, io, "D");
      expect(d.st!.key).toBe(a.st!.key);
    }
  });
  /** A, its devices B and C, and N that asks to be let in. */
  const waiting = async () => {
    const io = relay(), a = other(), b = other(), c = other(), n = other();
    await enable(a, CODE, io, "Mac");
    const B = await join(a, b, io, "B"), C = await join(a, c, io, "C");
    await round(n, CODE, io, "N");
    return { io, a, b, c, n, B, C, N: (await requests(a.st!, io))[0]!.id };
  };
  /** A relay that takes its time to say that it has what it was sent. */
  const slowly = (io: Rooms): Rooms => (s) => ({ ...io(s), put: async (rev, blob) => { const ok = await io(s).put(rev, blob); await wait(60); return ok; } });
  const wait = async (steps: number) => { for (let i = 0; i < steps; i++) await Promise.resolve(); };
  /** The removed one is off everywhere, has no key of now, and whoever stays agrees with this device. */
  const settled = async (io: Rooms, a: Keep & { st: State | null }, gone: (Keep & { st: State | null })[], stay: (Keep & { st: State | null })[], at: string) => {
    expect(await round(a, CODE, io, "Mac"), at).toBe("on");
    expect(a.st!.late, at).toBeUndefined();
    for (const d of stay) { await round(d, CODE, io, "x"); for (const q of d.st!.ask ?? []) answer(d, q.by, true, q.outs); await round(d, CODE, io, "x"); expect(d.st!.key, at).toBe(a.st!.key); expect(onList(d), at).toEqual(onList(a)); }
    for (const d of gone) { await round(d, CODE, io, "x"); expect(keysAll(d), at).not.toContain(a.st!.key); expect(onList(a), at).not.toContain(d.st!.id); }
  };
  const keysAll = (k: Keep & { st: State | null }) => [k.st!.key, ...k.st!.old];
  const TIMES = Array.from({ length: 24 }, (_, i) => i * 5);

  it.each(["approve", "revoke"])("stands while a device is let in, and that one arrives too: %s first", async (first) => {
    for (const steps of TIMES) {
      const { io, a, b, c, n, B, N } = await waiting(), at = `${first} first, ${steps} steps apart`;
      const does = { approve: () => approve(a, slowly(io), N), revoke: () => revoke(a, io, B) }, one = does[first as "approve"]();
      await wait(steps);
      await Promise.all([one, does[first === "approve" ? "revoke" : "approve"]()]);
      expect(onList(a), at).not.toContain(B);
      await round(n, CODE, io, "N"); confirm(n, matchFor(a.st!, N)); await round(n, CODE, io, "N");
      expect(onList(a), at).toContain(N);
      await settled(io, a, [b], [c, n], at);
    }
  });
  it.each(["key", "revoke"])("stands while a new recovery key is made, and the printed key works: %s first", async (first) => {
    for (const steps of TIMES) {
      const { io, a, b, c, B } = await waiting(), at = `${first} first, ${steps} steps apart`, does = { key: () => addRecovery(a, slowly(io)), revoke: () => revoke(a, io, B) }, one = does[first as "key"]();
      await wait(steps);
      const printed = (await Promise.all([one, does[first === "key" ? "revoke" : "key"]()])).find((x) => typeof x === "string") as string;
      expect(await typedBack(a, io, printed), at).toBe(true);
      await settled(io, a, [b], [c], at);
      expect(await recover(other(), printed, io, "New", Date.now(), true), at).toBe(CODE);
    }
  });
  it("two of them stand while a third device is let in", async () => {
    for (const steps of TIMES) {
      const { io, a, b, c, n, B, C, N } = await waiting(), at = `${steps} steps apart`, one = approve(a, slowly(io), N);
      await wait(steps); const two = revoke(a, io, B);
      await wait(steps); await Promise.all([one, two, revoke(a, io, C)]);
      await round(n, CODE, io, "N"); confirm(n, matchFor(a.st!, N)); await round(n, CODE, io, "N");
      expect(onList(a), at).toEqual([a.st!.id, N].sort());
      await settled(io, a, [b, c], [n], at);
    }
  });
  it("wins over letting the same device in, begun before it", async () => {
    let both = 0;
    for (const steps of TIMES) {
      const { io, a, b, c, n, N } = await waiting(), at = `${steps} steps apart`, one = approve(a, slowly(io), N).catch((e: Error) => e.message);
      await wait(steps);
      if (await revoke(a, io, N).catch(() => null)) { both++; await one; expect(onList(a), at).not.toContain(N); await settled(io, a, [n], [b, c], at); }
      else { expect(await one, at).not.toBeTypeOf("string"); expect(onList(a), at).toContain(N); } // not on the list yet: there was nothing to remove
    }
    expect(both).toBeGreaterThan(5);
  });
  it.each(["answerFor", "typedBack"])("stands while this device answers for another, or has its recovery key typed back: %s", async (what) => {
    for (const steps of TIMES) {
      const { io, a, b, c, B, C } = await waiting(), printed = await addRecovery(a, io), at = `${what}, ${steps} steps apart`;
      const one = what === "answerFor" ? answerFor(a, slowly(io), C) : typedBack(a, slowly(io), printed);
      await wait(steps);
      await Promise.all([one, revoke(a, io, B)]);
      await settled(io, a, [b], [c], at);
    }
  });
  it.each(["approve", "revoke", "addRecovery"])("sync turned off meanwhile: a step says so and brings nothing back: %s", async (what) => {
    for (const steps of TIMES) {
      const { io, a, B, N } = await waiting(), one = ({ approve: () => approve(a, io, N), revoke: () => revoke(a, io, B), addRecovery: () => addRecovery(a, io) })[what as "approve"]().then(() => "done", (e: Error) => e.message);
      await wait(steps);
      const done = a.st; a.st = null;
      expect(["done", "The device list isn't there: try again"], `${what}, ${steps}`).toContain(await one);
      expect(a.st, `${what}, ${steps}`).toBeNull(); expect(done).not.toBeNull();
    }
  });
  it("keys turned on here while a very slow relay answers are not replaced", async () => {
    const io = relay(), a = other(); let go = () => {};
    const gate = new Promise<void>((ok) => (go = ok)), going = round(a, CODE, (s) => ({ ...io(s), get: async () => { await gate; return io(s).get(); } }), "Mac");
    await enable(a, CODE, io, "Mac"); const { key, id } = a.st!;
    go(); expect(await going).toBe("on"); expect(a.st).toMatchObject({ key, id });
  });
  it("doesn't wait for one device after another", async () => {
    const io = relay(), a = other();
    await enable(a, CODE, io, "Mac");
    const ids: string[] = [];
    for (const n of ["B", "C", "D", "E", "F"]) ids.push(await join(a, other(), io, n));
    let steps = 0, now = 0;
    const tick = <T,>(f: () => Promise<T>) => { now++; return new Promise<void>((ok) => setTimeout(ok, 5)).then(() => { if (now) (steps++, (now = 0)); return f(); }); };
    await revoke(a, (s) => ({ get: () => tick(() => io(s).get()), put: (r, b) => tick(() => io(s).put(r, b)) }), ids[0]!);
    expect(a.st!.late).toBeUndefined();
    expect(steps).toBeLessThanOrEqual(12); // one after another it was over twice that, and each may wait for a silent relay
  });
});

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
