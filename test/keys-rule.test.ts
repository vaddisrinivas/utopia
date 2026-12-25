// @no-shell
// The device list between real devices over a relay (ADR 0168, reports/KEYS/list-rule.md): what each one follows, asks and hands on. The relay is a map with compare-and-swap.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addOrders, addRecovery, answer, answerFor, approve, confirm, contentKeys, current, devices, enable, hasRecovery, joinAgain, matchFor, ordersAt, pendMatch, publish, recover, requests, revoke, round, status, stillRemove, typedBack, typedIn, waiting, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { setRoot } from "@utopia/runtime/session/sync";
import { devicekeys as v287 } from "./fixtures/v287/sync.mjs";

const T = 1_800_000_000_000, DAY = 864e5, CODE = "keys-rule-aaaa-bbbb";
beforeEach(() => void (vi.useFakeTimers({ toFake: ["Date"], now: T }), setRoot(CODE)));
afterEach(() => void vi.useRealTimers());
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const relay = () => {
  const m = new Map<string, { rev: number; blob?: string }>(), r = { m, down: false, io: null as unknown as Rooms };
  const up = () => { if (r.down) throw new Error("offline"); };
  r.io = (s) => ({ get: async () => (up(), m.get(s.id) ?? { rev: 0 }), put: async (rev, blob) => (up(), (m.get(s.id)?.rev ?? 0) === rev && !!m.set(s.id, { rev: rev + 1, blob })) });
  return r;
};
type R = ReturnType<typeof relay>;
type K = Keep & { s: State | null; name: string };
const dev = (name: string): K => { const k = { name, s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
const sync = (k: K, r: R, alone = false) => round(k, CODE, r.io, k.name, Date.now(), alone);
const key = (k: K) => k.s!.key!, id = (k: K) => k.s!.id, names = (k: K) => devices(k.s).map((d) => d.name).sort();
async function letIn(by: K, d: K, r: R) {
  expect(await sync(d, r)).toBe("waiting");
  const me = d.s!.next?.id ?? id(d);
  await approve(by, r.io, me);
  await sync(d, r);
  confirm(d, matchFor(by.s!, me));
  expect(await sync(d, r)).toBe("on");
}
const yes = (k: K, by: K) => answer(k, id(by), true, k.s!.ask!.find((q) => q.by === id(by))!.outs);
const no = (k: K, by: K) => answer(k, id(by), false, []);
/** Mac, phone and tablet of one person, all heard of each other. */
async function three() {
  const r = relay(), mac = dev("Mac"), phone = dev("Phone"), tablet = dev("Tablet");
  await enable(mac, CODE, r.io, "Mac");
  await letIn(mac, phone, r);
  await letIn(mac, tablet, r);
  for (const k of [mac, phone, tablet]) expect(await sync(k, r)).toBe("on");
  return { r, mac, phone, tablet };
}

describe("a removal", () => {
  it("is asked about on the others; until the yes they use no new key, after it they have the same one", async () => {
    const { r, mac, phone, tablet } = await three(), old = key(tablet);
    await revoke(mac, r.io, id(phone));
    expect(key(mac)).not.toBe(old);
    expect(await sync(tablet, r)).toBe("held");
    expect(key(tablet)).toBe(old);
    expect(tablet.s!.ask).toMatchObject([{ name: "Mac", gone: [{ name: "Phone" }], me: false }]);
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
    expect(names(tablet)).toEqual(["Mac", "Tablet"]);
    await sync(mac, r);
    expect(waiting(mac.s)).toEqual([]);
  });
  it("the removed device is asked the same; its yes takes its key, its data's keys stay", async () => {
    const { r, mac, phone } = await three();
    await revoke(mac, r.io, id(phone));
    expect(await sync(phone, r)).toBe("revoked");
    expect(phone.s!.ask![0]!.me).toBe(true);
    yes(phone, mac);
    expect(status(phone.s)).toBe("revoked");
    expect(phone.s!.key).toBeUndefined();
    expect(phone.s!.old.length).toBeGreaterThan(0);
  });
  it("two devices remove different ones at once: each is asked about the other, and both end with one key and one list", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = dev("Laptop");
    await letIn(mac, laptop, r);
    await sync(tablet, r);
    await Promise.all([revoke(mac, r.io, id(phone)), revoke(tablet, r.io, id(laptop))]);
    expect(await sync(mac, r)).toBe("held");
    expect(await sync(tablet, r)).toBe("held");
    yes(mac, tablet); yes(tablet, mac);
    for (let i = 0; i < 3; i++) { await sync(mac, r); await sync(tablet, r); }
    expect(key(mac)).toBe(key(tablet));
    expect(names(mac)).toEqual(["Mac", "Tablet"]);
    expect(names(tablet)).toEqual(["Mac", "Tablet"]);
  });
  it("two remove each other: nobody decides but the persons; the third takes the side its person names", async () => {
    const { r, mac, phone, tablet } = await three();
    later(20 * DAY); // whom the Mac let in lately would go along with it
    await Promise.all([revoke(mac, r.io, id(phone)), revoke(phone, r.io, id(mac))]);
    expect(await sync(mac, r)).toBe("on");
    expect(await sync(phone, r)).toBe("on");
    expect(key(mac)).not.toBe(key(phone));
    expect(await sync(tablet, r)).toBe("held");
    expect(tablet.s!.ask!.map((q) => q.name).sort()).toEqual(["Mac", "Phone"]);
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
    expect(await sync(tablet, r)).toBe("on"); // what the phone signs asks nothing any more
  });
  it("two remove the same one at once: nobody is asked, and both end with one key", async () => {
    const { r, mac, phone, tablet } = await three();
    later(20 * DAY); // whom the Mac let in lately would go along with it
    await Promise.all([revoke(mac, r.io, id(phone)), revoke(tablet, r.io, id(phone))]);
    for (let i = 0; i < 3; i++) { expect(await sync(mac, r)).toBe("on"); expect(await sync(tablet, r)).toBe("on"); }
    expect(key(mac)).toBe(key(tablet));
  });
  it("N5 a device let in by one that was away gets the new key from it", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = dev("Laptop");
    const alone = relay();
    for (const [k, v] of r.m) alone.m.set(k, v); // the tablet and the laptop meet while the Mac sees nothing of it
    await letIn(tablet, laptop, alone);
    await revoke(mac, r.io, id(phone));
    expect(await sync(tablet, r)).toBe("held");
    yes(tablet, mac);
    await sync(tablet, r);
    expect(await sync(laptop, r)).toBe("held");
    yes(laptop, mac);
    expect(await sync(laptop, r)).toBe("on");
    expect(key(laptop)).toBe(key(mac));
    await sync(mac, r);
    expect(names(mac)).toEqual(["Laptop", "Mac", "Tablet"]);
  });
  it("reaches a device that was off for twelve of them, also when the removed ones empty the old places", async () => {
    const { r, mac, phone, tablet } = await three();
    await revoke(mac, r.io, id(phone));
    for (let i = 0; i < 11; i++) { const d = dev(`D${i}`); await letIn(mac, d, r); await revoke(mac, r.io, id(d)); }
    later(DAY);
    expect(await sync(tablet, r)).toBe("held");
    expect(tablet.s!.ask).toHaveLength(1);
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
    expect(contentKeys(tablet.s, CODE).length).toBe(contentKeys(mac.s, CODE).length);
  });
  it("M11 one that couldn't be delivered counts here at once, and after a day the person says it once more", async () => {
    const { r, mac, phone, tablet } = await three(), old = key(mac);
    r.down = true;
    await revoke(mac, r.io, id(phone));
    expect(key(mac)).not.toBe(old);
    expect(mac.s!.late).toBeTruthy();
    r.down = false;
    later(2 * DAY);
    expect(await sync(mac, r)).toBe("held");
    expect(await sync(tablet, r)).toBe("on");
    stillRemove(mac);
    expect(await sync(mac, r)).toBe("on");
    expect(await sync(tablet, r)).toBe("held");
  });
  it("M12 says who hasn't confirmed, and since when it was last heard", async () => {
    const { r, mac, phone, tablet } = await three();
    await revoke(mac, r.io, id(phone));
    later(3 * DAY);
    await sync(mac, r);
    expect(waiting(mac.s)).toEqual([{ id: id(tablet), name: "Tablet", at: expect.any(Number) }]);
    expect(waiting(mac.s)[0]!.at).toBeLessThanOrEqual(T + 5);
  });
  it("the order given to a removed device reaches it, and its answer comes back, also after weeks", async () => {
    const { r, mac, phone, tablet } = await three();
    await revoke(mac, r.io, id(phone));
    await addOrders(mac, r.io, () => [{ v: 1, signature: "aa", to: id(phone), what: "erase" }]);
    await sync(mac, r);
    yes(tablet, (await sync(tablet, r), mac));
    await sync(tablet, r);
    later(30 * DAY);
    await sync(phone, r);
    expect(await ordersAt(phone.s, r.io)).toHaveLength(1);
    await addOrders(phone, r.io, () => [{ v: 1, signature: "bb", did: "done" }]);
    for (const k of [mac, tablet]) expect((await ordersAt(k.s, r.io)).map((o) => o.signature).sort()).toEqual(["aa", "bb"]);
  });
});

describe("the cases a to d", () => {
  it("a. a runner waits; another own device it has known for 14 days answers for it", async () => {
    const { r, mac, phone, tablet } = await three(), pi = dev("Pi");
    await letIn(mac, pi, r);
    await sync(tablet, r);
    later(20 * DAY);
    await sync(pi, r, true);
    await revoke(mac, r.io, id(phone));
    expect(await sync(pi, r, true)).toBe("held");
    await sync(tablet, r);
    yes(tablet, mac);
    await sync(tablet, r);
    await answerFor(tablet, r.io, id(pi));
    expect(await sync(pi, r, true)).toBe("on");
    expect(key(pi)).toBe(key(mac));
  });
  it("b. two removals by one device are one question", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = dev("Laptop");
    await letIn(mac, laptop, r);
    await sync(tablet, r);
    await revoke(mac, r.io, id(phone));
    await revoke(mac, r.io, id(laptop));
    await sync(tablet, r);
    expect(tablet.s!.ask).toHaveLength(1);
    expect(tablet.s!.ask![0]!.gone.map((g) => g.name).sort()).toEqual(["Laptop", "Phone"]);
  });
  it("c. a wrong yes, M3, M4: the Mac shows it, and Join again ends it; the old place stays until the Mac let it in", async () => {
    const { r, mac, phone, tablet } = await three();
    later(20 * DAY); // whom the Mac let in lately would go along with it
    await Promise.all([revoke(mac, r.io, id(phone)), revoke(phone, r.io, id(mac))]);
    await sync(tablet, r);
    yes(tablet, phone);
    await sync(tablet, r);
    expect(key(tablet)).toBe(key(phone));
    await sync(mac, r);
    expect(waiting(mac.s).map((d) => d.name)).toEqual(["Tablet"]);
    joinAgain(tablet);
    const old = key(tablet);
    await sync(tablet, r);
    expect(key(tablet)).toBe(old);
    await letInAgain(mac, tablet, r);
    expect(key(tablet)).toBe(key(mac));
    expect(contentKeys(tablet.s, CODE).map((k) => Buffer.from(k).toString("hex"))).toContain(old);
    expect(tablet.s!.no).toEqual([]);
  });
  it("d. a wrong no: it is held and asks no more, nothing is lost, and a later yes still works", async () => {
    const { r, mac, phone, tablet } = await three();
    await revoke(mac, r.io, id(phone));
    await sync(tablet, r);
    no(tablet, mac);
    expect(await sync(tablet, r)).toBe("held");
    expect(tablet.s!.ask).toMatchObject([{ no: true }]);
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
  });
  it("what was added since it was shown isn't covered by the yes", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = dev("Laptop");
    await letIn(mac, laptop, r);
    await sync(tablet, r);
    await revoke(mac, r.io, id(phone));
    await sync(tablet, r);
    const shown = tablet.s!.ask![0]!.outs;
    await revoke(mac, r.io, id(laptop));
    await sync(tablet, r);
    expect(() => answer(tablet, id(mac), true, shown)).toThrow("look again");
  });
});
async function letInAgain(by: K, d: K, r: R) {
  await sync(d, r);
  const me = d.s!.next!.id;
  expect((await requests(by.s!, r.io)).map((q) => q.id)).toContain(me);
  await approve(by, r.io, me);
  await sync(d, r);
  confirm(d, matchFor(by.s!, me));
  expect(await sync(d, r)).toBe("on");
}

describe("joining", () => {
  it("S13 needs the number: anything else is refused, and before it no key is in use", async () => {
    const r = relay(), mac = dev("Mac"), laptop = dev("Laptop");
    await enable(mac, CODE, r.io, "Mac");
    await sync(laptop, r);
    await approve(mac, r.io, id(laptop));
    await sync(laptop, r);
    expect(laptop.s!.key).toBeUndefined();
    expect(pendMatch(laptop.s!)).toBe(matchFor(mac.s!, id(laptop)));
    expect(() => confirm(laptop, true as never)).toThrow("number changed");
  });
  it("a request stays for a week of the approving device's time, whatever clock wrote it, and nobody else's request goes with it", async () => {
    const r = relay(), mac = dev("Mac"), one = dev("One"), two = dev("Two");
    await enable(mac, CODE, r.io, "Mac");
    await round(one, CODE, r.io, "One", T - 30 * DAY);
    await round(two, CODE, r.io, "Two", T + 30 * DAY);
    await sync(mac, r);
    expect((await requests(mac.s!, r.io)).map((q) => q.name).sort()).toEqual(["One", "Two"]);
    later(8 * DAY);
    await sync(mac, r);
    expect(await requests(mac.s!, r.io)).toEqual([]);
  });
});

describe("the recovery key", () => {
  it("counts for the screens once it was typed back, brings a new device in, and the others follow it without a question", async () => {
    const { r, mac, tablet } = await three(), printed = await addRecovery(mac, r.io), fresh = dev("New");
    expect(hasRecovery(mac.s)).toBe(false);
    expect(await typedBack(mac, r.io, "0000-0000-0000-0000-0000-0000-0000-0000")).toBe(false);
    expect(await typedBack(mac, r.io, printed)).toBe(true);
    await sync(tablet, r);
    expect(hasRecovery(tablet.s)).toBe(true);
    expect(await recover(fresh, printed, r.io, "New")).toBe(CODE);
    expect(await sync(fresh, r)).toBe("on");
    expect(await sync(mac, r)).toBe("on");
    expect(names(mac)).toContain("New");
    expect(key(fresh)).toBe(key(mac));
  });
  it("M13 typed in as an unlock on a device, it ends when that device is removed", async () => {
    const { r, mac, phone } = await three(), printed = await addRecovery(mac, r.io);
    await sync(phone, r);
    expect(await typedIn(phone, r.io, printed)).toBe(true);
    await sync(mac, r);
    await revoke(mac, r.io, id(phone));
    await expect(recover(dev("Thief"), printed, r.io, "Thief")).rejects.toThrow("has ended");
  });
  it("one the remover didn't know was typed in ends as soon as a device that knew it follows", async () => {
    const { r, mac, phone, tablet } = await three(), printed = await addRecovery(mac, r.io), apart = relay();
    await sync(phone, r); await sync(tablet, r);
    for (const [k, v] of r.m) apart.m.set(k, v);
    await typedIn(phone, apart.io, printed);
    await sync(tablet, apart);
    await revoke(mac, r.io, id(phone));
    await sync(tablet, r);
    yes(tablet, mac);
    for (let i = 0; i < 2; i++) { await sync(tablet, r); await sync(mac, r); }
    expect(key(mac)).toBe(key(tablet));
    await expect(recover(dev("Thief"), printed, r.io, "Thief")).rejects.toThrow();
  });
});

describe("from 2.8.7", () => {
  /** A list of three made by 2.8.7 itself; each has said what signs for it, as 2.8.7 does at every sync. */
  const from287 = async () => {
    const r = relay(), mac = dev("Mac"), phone = dev("Phone"), tablet = dev("Tablet");
    await v287.enable(mac as never, CODE, r.io, "Mac");
    for (const d of [phone, tablet]) { await v287.round(d as never, CODE, r.io, d.name); await v287.approve(mac as never, r.io, id(d)); await v287.round(d as never, CODE, r.io, d.name); if (!key(d)) v287.confirm(d as never, true as never); }
    for (let i = 0; i < 2; i++) for (const d of [mac, phone, tablet]) { await v287.round(d as never, CODE, r.io, d.name); await v287.publish(d as never, r.io, { name: d.name } as never); }
    return { r, mac, phone, tablet };
  };
  it("everyone has the same list and key at once, and each is asked once whether these are all theirs", async () => {
    const { r, mac, phone, tablet } = await from287(), k = key(mac);
    for (let i = 0; i < 2; i++) for (const d of [mac, phone, tablet]) expect(await sync(d, r)).toBe("on");
    for (const d of [mac, phone, tablet]) { expect(names(d)).toEqual(["Mac", "Phone", "Tablet"]); expect(key(d)).toBe(k); expect(d.s!.all).toBe(true); }
  });
  it("one away for months: the removal made meanwhile is a question for it, and its yes brings it along", async () => {
    const { r, mac, phone, tablet } = await from287();
    await sync(mac, r);
    await revoke(mac, r.io, id(phone));
    later(90 * DAY);
    await sync(mac, r);
    expect(await sync(tablet, r)).toBe("held");
    expect(tablet.s!.ask).toMatchObject([{ name: "Mac", gone: [{ name: "Phone" }] }]);
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
  });
  it("M6 a removal 2.8.7 made, and one made after the update, reach it one after the other", async () => {
    const { r, mac, phone, tablet } = await from287(), old = key(tablet);
    await v287.revoke(mac as never, r.io, id(phone));
    await sync(mac, r);
    later(90 * DAY);
    expect(await sync(tablet, r)).toBe("held");
    expect(tablet.s!.ask).toMatchObject([{ gone: [{ name: "Phone" }], me: false }]);
    expect(key(tablet)).toBe(old);
    answer(tablet, tablet.s!.ask![0]!.by, true, tablet.s!.ask![0]!.outs);
    expect(await sync(tablet, r)).toBe("on");
    expect(await sync(mac, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
    expect(names(tablet)).toEqual(["Mac", "Tablet"]);
  });
  it("N2 one the list doesn't know any more is told to join again, keeps its data's keys, and can", async () => {
    const { r, mac, phone, tablet } = await from287(), helper = dev("Late");
    await v287.round(helper as never, CODE, r.io, "Late");
    const before = structuredClone(mac.s);
    await v287.approve(mac as never, r.io, id(helper));
    await v287.round(helper as never, CODE, r.io, "Late");
    if (!key(helper)) v287.confirm(helper as never, true as never);
    mac.s = before; // the Mac's copy from before it let that one in; the relay lost the newer one
    r.m.clear();
    await sync(mac, r);
    await revoke(mac, r.io, id(phone));
    await sync(helper, r);
    expect(helper.s!.ask).toMatchObject([{ name: "Mac", me: true }]); // it would fall off: so it is told that it was removed
    joinAgain(helper);
    await letInAgain(mac, helper, r);
    expect(key(helper)).toBe(key(mac));
    void tablet;
  });
  it("its state is read as it lies there, before any sync", async () => {
    const { mac } = await from287();
    expect(status(mac.s)).toBe("on");
    expect(contentKeys(mac.s, CODE)).toHaveLength(1);
    expect(current(mac.s)!.book.first).toHaveLength(3);
  });
});

it("two devices that hold the same write nothing more", async () => {
  const { r, mac, phone, tablet } = await three();
  await revoke(mac, r.io, id(phone));
  await sync(tablet, r); yes(tablet, mac);
  for (let i = 0; i < 4; i++) for (const k of [mac, tablet]) { await sync(k, r); await publish(k, r.io, { name: k.name } as never); }
  const at = JSON.stringify([...r.m]);
  for (let i = 0; i < 3; i++) for (const k of [mac, tablet]) expect(await sync(k, r)).toBe("on");
  expect(JSON.stringify([...r.m])).toBe(at);
});

it("two that let each other in and removed others still make one list", async () => {
  const { r, mac, phone, tablet } = await three(), one = dev("One"), two = dev("Two");
  await letIn(mac, one, r); await letIn(mac, two, r);
  await sync(tablet, r); await sync(phone, r);
  await revoke(tablet, r.io, id(one)); await revoke(tablet, r.io, id(two));
  expect(names(tablet)).toEqual(["Mac", "Phone", "Tablet"]);
  await sync(phone, r); yes(phone, tablet);
  expect(await sync(phone, r)).toBe("on");
  await sync(mac, r); yes(mac, tablet);
  expect(await sync(mac, r)).toBe("on");
  expect([key(mac), key(phone)]).toEqual([key(tablet), key(tablet)]);
  expect(names(mac)).toEqual(["Mac", "Phone", "Tablet"]);
});
