// @vitest-environment jsdom
// A phone that isn't the one that asked (ADR 0172): put back from a backup, or moved straight from another. The database is there; a workplace app stays shut until this phone has
// asked the group. What says so has two halves, the mark in the phone's folder and this phone's own number in its Keychain, and one alone says nothing. The own apps ask for neither.
import { beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
const phone = vi.hoisted(() => ({ kept: new Set<string>(), full: false, chain: new Map<string, string>(), opts: [] as unknown[], locked: false, front: [] as ((s: string) => void)[], file: "../packages/net/secrets.ts" }));
vi.mock("@utopia/native/deviceModule", () => ({ driver: { device: () => ({ asked: (ws: string) => phone.kept.has(ws), setAsked: (ws: string) => { if (phone.full) throw new Error("no room"); phone.kept.add(ws); } }) } }));
const shut = () => { if (phone.locked) throw new Error("User interaction is not allowed."); };
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 4,
  getItem: (k: string) => (shut(), phone.chain.get(k) ?? null), setItem: (k: string, v: string, o: unknown) => { shut(); phone.chain.set(k, v); phone.opts.push(o); },
}));
vi.mock("react-native", async (o) => ({ ...(await o<object>()), AppState: { addEventListener: (_: string, f: (s: string) => void) => (phone.front.push(f), { remove() {} }) } }));
vi.mock("@utopia/util/platform", async (o) => ({ ...(await o<object>()), isWeb: () => false }));
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn"));

const owner = keygen(), ID = "utopia.asked";
/** Utopia starts: nothing is left in memory, only what the phone kept. Each pair: may the shop's app open, is its group still to be asked; then the same of the person's own app. */
async function start() {
  vi.resetModules(); phone.front.length = 0;
  vi.doMock("@utopia/net/secrets", () => import(phone.file)); // the phone's own file, not the browser's, and anew: a stand-in outlives resetModules, with what it holds in memory
  const rules = await import("@utopia/net/rules"); await import("@utopia/native/asked");
  return { ...rules, now: () => [rules.mayOpen("till"), rules.unasked("till"), rules.mayOpen("diary"), rules.unasked("diary")] };
}
const SHUT = [false, true, true, false], OPEN = [true, false, true, false];
beforeEach(async () => {
  localStorage.clear(); phone.kept.clear(); phone.chain.clear(); phone.opts.length = 0; phone.full = phone.locked = false; vi.resetModules();
  const r = { v: 1, ws: "shop", wsName: "Shop", by: "Asha", to: "m1", n: 1, group: "g", name: "Staff", holds: ["till"], limits: { scope: "workspace" } };
  expect((await import("@utopia/net/manage")).takeRules(sign(r as never, owner.secret), owner.key, "m1")).toBe("");
  localStorage.setItem("utopia:ws:shop", JSON.stringify({ id: "shop", apps: ["till"] }));
});
const asked = async () => { const u = await start(); u.heardHere.add("shop"); expect(u.now()).toEqual(OPEN); };

it("the database alone opens no workplace app; the group's answer does, also after a restart", async () => {
  const u = await start(); expect(u.now()).toEqual(SHUT); expect(phone.chain.size).toBe(0);
  u.heardHere.add("shop"); // the group answered (managedRounds.ts)
  expect([u.now(), phone.kept.size, phone.opts]).toEqual([OPEN, 1, [{ keychainAccessible: 4 }]]); // for this device only, from the first unlock on
  expect((await start()).now()).toEqual(OPEN);
});

for (const [what, change] of [
  ["moved straight to a new iPhone, the folder came along and the number didn't", () => phone.chain.delete(ID)],
  ["moved to a phone that has a number of its own", () => phone.chain.set(ID, "f".repeat(32))],
  ["removed and installed again on the same iPhone: the number is there, the folder isn't", () => phone.kept.clear()],
] as [string, () => void][]) it(`${what}: shut, and the group is asked first`, async () => {
  await asked(); change(); const had = phone.chain.get(ID);
  const u = await start(); expect(u.now()).toEqual(SHUT); expect(phone.chain.get(ID)).toBe(had); // looking makes no number
  u.heardHere.add("shop"); expect(u.now()).toEqual(OPEN);
  expect((await start()).now()).toEqual(OPEN); expect(phone.chain.get(ID)).toMatch(/^[0-9a-f]{32}$/);
  if (had) expect(phone.chain.get(ID)).toBe(had);
});

it("not unlocked since the phone started: shut for now, no new number; after the unlock open again, and nobody was asked", async () => {
  await asked(); const had = phone.chain.get(ID), marks = [...phone.kept]; phone.locked = true;
  const u = await start(), told = vi.fn(); u.onRules(told);
  expect([u.now(), u.heardHere.unsure()]).toEqual([SHUT, true]);
  phone.locked = false; phone.front.forEach((f) => f("active"));
  expect([u.now(), u.heardHere.unsure(), told.mock.calls.length]).toEqual([OPEN, false, 1]); // what shows the apps is told
  expect([phone.chain.get(ID), [...phone.kept]]).toEqual([had, marks]);
});

it("the group answers while the number can't be read: open for this run, and asked again at the next start", async () => {
  await asked(); phone.kept.clear(); const had = phone.chain.get(ID); phone.locked = true;
  const u = await start(); u.heardHere.add("shop"); expect(u.now()).toEqual(OPEN);
  phone.locked = false; expect(phone.chain.get(ID)).toBe(had); expect((await start()).now()).toEqual(SHUT);
});

it("a phone without room for the mark opens the apps now, and asks again at the next start", async () => {
  phone.full = true; await asked(); expect((await start()).now()).toEqual(SHUT);
});
