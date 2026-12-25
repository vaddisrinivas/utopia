// Recovery (ADR 0141): however many devices were removed, by whom and in which order, here or on 2.8.7 before the update, the newest key comes back.
import { describe, expect, it } from "vitest";
import { addRecovery, answer, approve, confirm, Doubt, enable, matchFor, recover, recoveryStale, requests, revoke, round, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { setRoot } from "@utopia/runtime/session/sync";
import { devicekeys as old, sync as oldSync } from "./fixtures/v287/sync.mjs";

const CODE = "dk-test-code-recovery";
const relay = () => {
  const boxes = new Map<string, { rev: number; blob?: string }>();
  const at = (id: string) => boxes.get(id) ?? boxes.set(id, { rev: 0 }).get(id)!;
  const io: Rooms = (s) => ({ get: async () => ({ ...at(s.id) }), put: async (rev, blob) => (rev !== at(s.id).rev ? false : (boxes.set(s.id, { rev: rev + 1, blob }), true)) });
  return { io, boxes };
};
const keep = (): Keep & { s: State | null } => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
const fresh = () => (setRoot(CODE), oldSync.setRoot(CODE));

/** Two devices, `mine` and `theirs`; `by287`: the group was made on 2.8.7, before both were updated. */
async function world(by287 = false) {
  fresh();
  const { io, boxes } = relay(), mine = keep(), theirs = keep();
  const left = by287 ? old : { enable, round, requests, approve };
  await left.enable(mine, CODE, io, "Mac");
  const extra = async (name: string, k = keep()) => {
    await left.round(k, CODE, io, name);
    const { id } = (await left.requests(mine.s!, io)).find((x) => x.name === name)!;
    await left.approve(mine, io, id);
    await left.round(k, CODE, io, name);
    if (by287) await old.publish(k, io, { name } as never); else confirm(k, matchFor(mine.s!, id));
    return k;
  };
  await extra("Phone", theirs);
  return { io, boxes, mine, theirs, extra };
}
type World = Awaited<ReturnType<typeof world>>;
/** The question comes before anything: nothing is kept on the device, nothing written on the relay. */
async function asksFirst(w: World, text: string) {
  const back = keep(), lies = () => JSON.stringify([...w.boxes].filter(([, b]) => b.blob)), was = lies(); // asking for a place that is empty leaves none
  await expect(recover(back, text, w.io, "New phone")).rejects.toThrow(/can't confirm who wrote.*Nothing was changed here.*new sync code/);
  await expect(recover(back, text, w.io, "New phone")).rejects.toThrow(Doubt);
  expect([back.s, lies()]).toEqual([null, was]);
}

describe.each([false, true])("a group made on 2.8.7: %s", (by287) => {
  it.each([0, 1, 2])("removals before the update, then as many here (%s): the recovery key brings it back", async (n) => {
    const w = await world(by287), victims = [];
    for (let i = 0; i < 2 * n; i++) victims.push(await w.extra(`V${i}`));
    const text = await (by287 ? old : { addRecovery }).addRecovery(w.mine, w.io);
    for (const [i, v] of victims.entries()) await (i < n && by287 ? old.revoke : revoke)(w.mine, w.io, v.s!.id);
    await round(w.mine, CODE, w.io, "Mac");
    fresh();
    const back = keep();
    if (by287 && n) return void (await expect(recover(back, text, w.io, "New phone")).rejects.toThrow("has ended")); // whoever was removed here may have known it
    if (by287) await asksFirst(w, text);
    expect(await recover(back, text, w.io, "New phone", Date.now(), by287)).toBe(CODE);
    expect(back.s!.key).toBe(w.mine.s!.key);
    expect(!!back.s!.unchecked).toBe(by287);
  });
});

type Who = "mine" | "theirs";
const removals: Who[][] = [[], ["mine"], ["theirs"], ["theirs", "mine"], ["mine", "theirs"], ["theirs", "theirs"]];
it.each(removals.map((r) => [r.join(" then ") || "nobody", r] as const))("a key made by one device, others removed by %s: a new device gets the newest key", async (_n, order) => {
  const w = await world(), victims = [await w.extra("V1"), await w.extra("V2")], text = await addRecovery(w.mine, w.io);
  let last = w.mine;
  for (const [i, by] of order.entries()) {
    last = w[by];
    await round(last, CODE, w.io, "x");
    const other = i > 0 && order[i - 1] !== by; // the other one made the last removal: this one is asked
    expect(!!last.s!.ask).toBe(other);
    if (other) { for (const q of last.s!.ask!) answer(last, q.by, true, q.outs); await round(last, CODE, w.io, "x"); }
    await revoke(last, w.io, victims[i]!.s!.id);
  }
  fresh();
  const back = keep();
  expect(await recover(back, text, w.io, "New phone")).toBe(CODE);
  expect([back.s!.key, !!back.s!.unchecked]).toEqual([last.s!.key, false]);
});

describe("a key made here", () => {
  it("a removal, or a key 2.8.7 made, asks for a new recovery key", async () => {
    const w = await world(true), victim = await w.extra("V1");
    await old.addRecovery(w.mine, w.io);
    await round(w.mine, CODE, w.io, "Mac");
    expect(recoveryStale(w.mine.s)).toBe(true);
    await addRecovery(w.mine, w.io);
    expect(recoveryStale(w.mine.s)).toBe(false);
    await revoke(w.mine, w.io, victim.s!.id);
    expect(recoveryStale(w.mine.s)).toBe(true);
    await addRecovery(w.mine, w.io);
    expect(recoveryStale(w.mine.s)).toBe(false);
  });
  it("a removal in a group made here asks for a new recovery key", async () => {
    const w = await world(), victim = await w.extra("V1");
    await addRecovery(w.mine, w.io);
    expect(recoveryStale(w.mine.s)).toBe(false);
    await revoke(w.mine, w.io, victim.s!.id);
    expect(recoveryStale(w.mine.s)).toBe(true);
  });
  it("another device changes the sync code after the key was made: the key stays with the earlier code", async () => {
    const w = await world(), text = await addRecovery(w.mine, w.io);
    await enable(keep(), `${CODE}-changed`, w.io, "Other");
    fresh();
    expect(await recover(keep(), text, w.io, "New phone")).toBe(CODE);
  });
});
