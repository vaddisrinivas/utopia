// App locks after a removal (ADR 0168): the wrap and the app's own key move on, old data opens, and a removed device that knows the code and every old key opens nothing new.
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
type Dev = { store: Map<string, string>; keys: Map<string, string> };
const CODE = "keys-locks-code-1", dev = (): Dev => ({ store: new Map(), keys: new Map([["sync", JSON.stringify({ relay: "x", code: CODE })]]) });
let cur = dev();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => void cur.store.set(k, v), removeItem: (k: string) => void cur.store.delete(k) } });
const lock = await import("@utopia/sync/applock");
const { keep } = await import("@utopia/sync/devicesync");
const { answer, approve, confirm, enable, matchFor, requests, revoke, round } = await import("@utopia/sync/devicekeys");
type Rooms = import("@utopia/sync/devicekeys").Rooms;

const relay = (boxes = new Map<string, { rev: number; blob?: string }>()): Rooms => (s) => {
  const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
  return { get: async () => ({ ...b }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
};
const ID = "habits", at = `utopia:data:${ID}`;
const on = (d: Dev) => (lock.relock(), (cur = d));
const save = (v: object) => cur.store.set(at, JSON.stringify(lock.toStore(ID, v)));
const read = async () => { await lock.unlock(ID); return lock.view(ID, JSON.parse(cur.store.get(at)!)); };
/** The library as it reaches a device: its data and its locks. */
const send = (to: Dev) => { const locks = lock.snapLocks([ID]), data = JSON.parse(cur.store.get(at)!); on(to); cur.store.set(at, JSON.stringify(data)); lock.takeLocks(locks, () => data, [ID]); };
const join = async (io: Rooms, a: Dev, b: Dev, name: string) => {
  on(b); await round(keep, CODE, io, name);
  on(a); const { id } = (await requests(keep.get()!, io))[0]; await approve(keep, io, id); const n = matchFor(keep.get()!, id);
  on(b); await round(keep, CODE, io, name); confirm(keep, n); await round(keep, CODE, io, name);
  on(a); await round(keep, CODE, io, "A");
  return id;
};
let A = dev(), B = dev(), Lost = dev(), io = relay();
beforeEach(async () => {
  [A, B, Lost, io] = [dev(), dev(), dev(), relay()];
  on(A);
  await enable(keep, CODE, io, "A");
});
const lockIt = async (v: object) => { const k = await lock.newLock(ID); cur.store.set(at, JSON.stringify(lock.sealWith(ID, k, v))); };

it("two devices reach one new key on their own, old data opens, and the removed one opens nothing saved since", async () => {
  await join(io, A, B, "B");
  const lost = await join(io, A, Lost, "Lost");
  await lockIt({ n: "before" });
  send(Lost); expect(await read()).toEqual({ n: "before" });
  on(A); send(B);
  on(A); await revoke(keep, io, lost);
  on(B); await round(keep, CODE, io, "B"); for (const q of keep.get()!.ask!) answer(keep, q.by, true, q.outs); await round(keep, CODE, io, "B");
  const theirs = lock.snapLocks([ID])!; // B moves its record before it hears from A
  on(A); const ours = lock.snapLocks([ID])!;
  expect(ours[ID].s).toBe(theirs[ID].s);
  const names = (l: object) => Object.keys(l).sort();
  expect(names(ours)).toEqual(names(theirs)); // the same key ids: the same key
  expect(names(ours)).toHaveLength(3);
  expect(await read()).toEqual({ n: "before" }); // not rewritten, still opens
  save({ n: "after" });
  send(B); expect(await read()).toEqual({ n: "after" });
  on(A); send(Lost);
  await expect(read()).rejects.toThrow();
  expect(JSON.stringify(lock.view(ID, JSON.parse(cur.store.get(at)!)))).not.toContain("after");
});

it("a lock 2.8.7 left under the sync code's key opens and moves once", async () => {
  const mine = A.keys.get("devices")!;
  A.keys.delete("devices"); // as 2.8.7 wrapped it: by the code
  await lockIt({ n: 1 });
  const first = lock.snapLocks([ID])![ID].s;
  A.keys.set("devices", mine);
  lock.relock();
  const moved = lock.snapLocks([ID])![ID].s;
  expect(moved).not.toBe(first);
  expect(lock.snapLocks([ID])![ID].s).toBe(moved);
  send(B); // not on the list: it has the code only
  await expect(read()).rejects.toThrow();
  on(A); expect(await read()).toEqual({ n: 1 });
});
