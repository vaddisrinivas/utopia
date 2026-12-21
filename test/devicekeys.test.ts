import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import * as crdt from "@utopia/runtime/session/crdt";
import { addRecovery, approve, check, codeBits, codeLevel, devices, enable, hasRecovery, recover, requests, retire, revoke, round, status, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { codeMaster, open, seal, setRoot, space2, syncCrdt, type Io } from "@utopia/runtime/session/sync";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }));
afterEach(() => void vi.useRealTimers());

const CODE = "dk-test-code-aaaa";
/** A relay: a mailbox per space id, compare-and-swap like the real one. */
const relay = () => {
  const boxes = new Map<string, { rev: number; blob?: string }>();
  const io: Rooms = (s) => {
    const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
    return { get: async () => ({ rev: b.rev, blob: b.blob }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
  };
  return { boxes, io };
};
const keep = (): Keep & { s: State | null } => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
const join = async (a: ReturnType<typeof keep>, b: ReturnType<typeof keep>, r: ReturnType<typeof relay>, name = "Phone") => {
  expect(await round(b, CODE, r.io, name)).toBe("waiting");
  const [ask] = await requests(a.s!, r.io);
  expect(ask.check).toBe(check(ask.pub)); // both screens show this
  await approve(a, r.io, ask.id);
  expect(await round(b, CODE, r.io, name)).toBe("on");
};
beforeEach(() => setRoot(CODE));

describe("device keys", () => {
  it("enable moves the relay space off the code: the code alone no longer opens it", async () => {
    const r = relay(), a = keep(), before = space2(CODE);
    expect(before.old).toBeTruthy();
    expect(await round(a, CODE, r.io, "Mac")).toBe("off"); // nothing on: sync is as before
    await enable(a, CODE, r.io, "Mac");
    const now = space2(CODE);
    expect(now.id).not.toBe(before.id);
    expect(now.old).toBeUndefined();
    const blob = seal(now.key, { secret: 1 }, now.id, 1);
    expect(() => open(before.key, blob, before.id, 1)).toThrow();
    expect(() => open(codeMaster(CODE), blob)).toThrow();
    expect(status(a.s)).toBe("on");
  });

  it("keeps this device's existing data: the library moves into the new space on the next sync, a second device reads it", async () => {
    const r = relay(), content = relay(), a = keep(), b = keep(), box = (s: { id: string }) => content.io(s as never) as Io;
    const lib = { order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, grants: { n: true }, data: { n: { items: [{ id: 1, t: "kept" }], title: "T" } } };
    const sa = crdt.seed(lib), legacy = space2(CODE);
    await syncCrdt(box(legacy), legacy, sa); // before: under the code
    await enable(a, CODE, r.io, "Mac");
    await syncCrdt(box(space2(CODE)), space2(CODE), sa); // after: same store, the new space
    expect(await retire(box(legacy), legacy, box(space2(CODE)), space2(CODE))).toBe(true); // the old copy is overwritten so the code can't read it
    expect(() => open(legacy.key, content.boxes.get(legacy.id)!.blob!, legacy.id, 2)).toThrow();
    await join(a, b, r);
    const sb = crdt.seed({});
    await syncCrdt(box(space2(CODE)), space2(CODE), sb);
    expect((crdt.snapshot(sb) as any).data.n.items).toEqual([{ id: 1, t: "kept" }]);
    expect(space2(CODE).id).not.toBe(legacy.id);
  });

  it("enrols a new device: it asks, shows a check code, is approved and then holds the same key", async () => {
    const r = relay(), a = keep(), b = keep();
    await enable(a, CODE, r.io, "Mac");
    const idA = space2(CODE).id;
    await join(a, b, r);
    expect(b.s!.key).toBe(a.s!.key);
    expect(devices(a.s).map((d) => d.name)).toEqual(["Mac", "Phone"]);
    expect(space2(CODE).id).toBe(idA);
    expect(await requests(a.s!, r.io)).toEqual([]); // the request is gone
  });

  it("a device with only the code cannot enrol itself, forge a ring, or remove anyone", async () => {
    const r = relay(), a = keep(), b = keep();
    await enable(a, CODE, r.io, "Mac");
    await join(a, b, r);
    const attacker = keep();
    expect(await round(attacker, CODE, r.io, "Thief")).toBe("waiting");
    expect(attacker.s!.key).toBeUndefined();
    // a forged ring with a higher epoch and nobody in it: nobody is removed, nothing changes
    const s = room("ring");
    const forged = { epoch: 9, devices: {}, mac: "00" };
    const box = r.boxes.get(s.id)!;
    box.blob = seal(s.key, forged, s.id, box.rev + 1);
    box.rev++;
    expect(await round(b, CODE, r.io, "Phone")).toBe("on");
    expect(b.s!.epoch).toBe(1);
    // a same-epoch forgery is overwritten with the genuine ring
    box.blob = seal(s.key, { epoch: 1, devices: {}, mac: "00" }, s.id, box.rev + 1);
    box.rev++;
    expect(await round(a, CODE, r.io, "Mac")).toBe("on");
    const back = open(s.key, box.blob, s.id, box.rev) as any;
    expect(Object.keys(back.devices)).toHaveLength(2);
  });

  it("revoke: a new key for the others, the removed device is told and cannot read what comes next", async () => {
    const r = relay(), a = keep(), b = keep(), c = keep();
    await enable(a, CODE, r.io, "Mac");
    await join(a, b, r, "Phone");
    await join(a, c, r, "Old tablet");
    const k1 = a.s!.key, old = space2(CODE), idC = Object.keys(a.s!.ring!.devices).find((i) => a.s!.ring!.devices[i].name === "Old tablet")!;
    await revoke(a, r.io, idC);
    expect(a.s!.epoch).toBe(2);
    expect(a.s!.key).not.toBe(k1);
    const fresh = space2(CODE);
    expect(fresh.id).not.toBe(old.id);
    expect(await round(b, CODE, r.io, "Phone")).toBe("on"); // follows
    expect(b.s!.key).toBe(a.s!.key);
    expect(await round(c, CODE, r.io, "Old tablet")).toBe("revoked");
    expect(c.s!.key).toBeUndefined();
    expect(await round(c, CODE, r.io, "Old tablet")).toBe("revoked"); // and stays so
    expect(devices(a.s).map((d) => d.name)).toEqual(["Mac", "Phone"]);
    // c's old key cannot open a blob written under the new one
    expect(() => open(old.key, seal(fresh.key, { x: 1 }, fresh.id, 2), fresh.id, 2)).toThrow();
    await expect(revoke(a, r.io, a.s!.id)).rejects.toThrow(/itself/);
  });

  it("a device offline across two revokes still follows (and ignores a ring that doesn't grow from its key)", async () => {
    const r = relay(), a = keep(), b = keep(), c = keep(), d = keep();
    await enable(a, CODE, r.io, "Mac");
    for (const [k, n] of [[b, "B"], [c, "C"], [d, "D"]] as const) await join(a, k, r, n);
    const id = (n: string) => Object.keys(a.s!.ring!.devices).find((i) => a.s!.ring!.devices[i].name === n)!;
    await revoke(a, r.io, id("C"));
    await revoke(a, r.io, id("D"));
    expect(a.s!.epoch).toBe(3);
    expect(await round(b, CODE, r.io, "B")).toBe("on");
    expect(b.s!.epoch).toBe(3);
    expect(b.s!.key).toBe(a.s!.key);
    // c missed both: removed at epoch 2, and the ring now is epoch 3, which it can't verify, so it is not told wrongly either way
    expect(await round(c, CODE, r.io, "C")).not.toBe("waiting");
  });

  it("recovery key: all devices lost, the printed key opens a new device without escrow, and follows a later revoke", async () => {
    const r = relay(), a = keep(), b = keep();
    await enable(a, CODE, r.io, "Mac");
    await join(a, b, r);
    const text = await addRecovery(a, r.io);
    expect(text).toMatch(/^([0-9a-f]{4}-){7}[0-9a-f]{4}$/);
    expect(hasRecovery(a.s)).toBe(true);
    expect(devices(a.s).every((d) => d.name !== "Recovery key")).toBe(true);
    const blobs = JSON.stringify([...r.boxes.values()]);
    expect(blobs).not.toContain(a.s!.key!); // nothing readable on the relay
    expect(blobs).not.toContain(text.replace(/-/g, ""));
    const lost = keep(); // a new device: no state at all
    setRoot(CODE);
    const code = await recover(lost, text, r.io, "New phone");
    expect(code).toBe(CODE);
    expect(lost.s!.key).toBe(a.s!.key);
    expect(devices(lost.s).map((d) => d.name)).toContain("New phone");
    await expect(recover(keep(), "0".repeat(32), r.io, "x")).rejects.toThrow(/No recovery data/);
    await expect(recover(keep(), "nope", r.io, "x")).rejects.toThrow(/recovery key/);
    // a revoke makes a new key and the note follows it, so the same printed key still works
    const id = Object.keys(lost.s!.ring!.devices).find((i) => lost.s!.ring!.devices[i].name === "Mac")!;
    await revoke(lost, r.io, id);
    const again = keep();
    await recover(again, text, r.io, "Third");
    expect(again.s!.key).toBe(lost.s!.key);
    expect(again.s!.epoch).toBe(2);
  });

  it("only the owner of the key re-wraps: another code, another group, no state carried over", async () => {
    const r = relay(), a = keep();
    await enable(a, CODE, r.io, "Mac");
    expect(await round(a, "some-other-code-bbbb", r.io, "Mac")).toBe("off");
    expect(a.s).toBeNull();
    setRoot("some-other-code-bbbb");
  });

  it("property: after any run of joins and revokes every remaining device holds the head key and no removed one can follow", async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.constantFrom("join", "revoke"), { minLength: 1, maxLength: 7 }), async (ops) => {
      const r = relay(), a = keep(), all: { k: ReturnType<typeof keep>; name: string; gone: boolean }[] = [];
      setRoot(CODE);
      await enable(a, CODE, r.io, "Root");
      let n = 0;
      for (const op of ops) {
        if (op === "join") { const k = keep(), name = `D${n++}`; await join(a, k, r, name); all.push({ k, name, gone: false }); }
        else { const t = all.find((x) => !x.gone); if (t) { await revoke(a, r.io, Object.keys(a.s!.ring!.devices).find((i) => a.s!.ring!.devices[i].name === t.name)!); t.gone = true; } }
      }
      for (const x of all) {
        const s = await round(x.k, CODE, r.io, x.name);
        if (x.gone) { expect(s).not.toBe("on"); expect(x.k.s!.key === a.s!.key).toBe(false); }
        else { expect(s).toBe("on"); expect(x.k.s!.key).toBe(a.s!.key); }
      }
    }), { numRuns: 12 });
  }, 60_000);
});

describe("no data is ever lost", () => {
  const lib = { order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, grants: { n: true }, data: { n: { items: Array.from({ length: 40 }, (_, i) => ({ id: i + 1, t: `note ${i}` })), title: "T" } } };
  const readAll = async (content: ReturnType<typeof relay>) => { const st = crdt.seed({}); await syncCrdt(content.io(space2(CODE) as never) as Io, space2(CODE), st); return (crdt.snapshot(st) as any).data.n.items.length; };

  it("every item opens after enable, enrol, revoke and recovery", async () => {
    const r = relay(), content = relay(), a = keep(), b = keep(), c = keep(), d = keep(), put = async () => syncCrdt(content.io(space2(CODE) as never) as Io, space2(CODE), crdt.seed(lib));
    const legacy = space2(CODE), sa = crdt.seed(lib);
    await syncCrdt(content.io(legacy as never) as Io, legacy, sa);
    await enable(a, CODE, r.io, "Mac");
    await put();
    expect(await readAll(content)).toBe(40);
    await join(a, b, r); await join(a, c, r, "Old");
    expect(await readAll(content)).toBe(40);
    const text = await addRecovery(a, r.io);
    await revoke(a, r.io, Object.keys(a.s!.ring!.devices).find((i) => a.s!.ring!.devices[i].name === "Old")!);
    expect(await round(b, CODE, r.io, "Phone")).toBe("on");
    await put(); // a device that still holds its library carries it into the new epoch's space
    expect(await readAll(content)).toBe(40);
    await recover(d, text, r.io, "New");
    expect(await readAll(content)).toBe(40);
    expect(d.s!.key).toBe(a.s!.key);
  });

  it("the old copy is only overwritten when the new space holds all of it", async () => {
    const r = relay(), content = relay(), a = keep(), legacy = space2(CODE);
    await syncCrdt(content.io(legacy as never) as Io, legacy, crdt.seed(lib));
    await enable(a, CODE, r.io, "Mac");
    const now = space2(CODE), box = (s: { id: string }) => content.io(s as never) as Io;
    expect(await retire(box(legacy), legacy, box(now), now)).toBe(false); // the new space is still empty: the old copy stays
    const old = content.boxes.get(legacy.id)!;
    expect((open(legacy.key, old.blob!, legacy.id, old.rev) as any).crdt).toBeTruthy();
    const other = crdt.seed({}); crdt.edit(other, {}, { data: { other: { x: 1 } } });
    await syncCrdt(box(now), now, other); // new space has something else, not the old content
    expect(await retire(box(legacy), legacy, box(now), now)).toBe(false);
    const again = relay(), at = (x: { id: string }) => again.io(x as never) as Io;
    const same = crdt.seed(lib); // one store into both, as a real device does (two separate seeds stamp equal values differently, which the guard rightly treats as not the same)
    await syncCrdt(at(legacy), legacy, same);
    await syncCrdt(at(now), now, same); // a new space that does hold all of it
    expect(await retire(at(legacy), legacy, at(now), now)).toBe(true);
    expect(() => open(legacy.key, again.boxes.get(legacy.id)!.blob!, legacy.id, again.boxes.get(legacy.id)!.rev)).toThrow(); // and only then is the old copy gone
  });
});

describe("code strength (H003)", () => {
  it("generated codes are 96 bits and strong", () => {
    expect(codeBits("a1b2-c3d4-e5f6-0718-293a-4b5c")).toBe(96);
    expect(codeLevel("a1b2-c3d4-e5f6-0718-293a-4b5c")).toBe("strong");
  });
  it("short, common or patterned typed codes are weak; a long mixed phrase is not", () => {
    for (const c of ["abc", "password", "letmein123", "qwerty", "1234567890", "aaaaaaaaaaaa", "my dog rex"]) expect(codeLevel(c)).toBe("weak");
    expect(codeLevel("Correct-horse-battery-staple-92!")).toBe("strong");
  });
});

// helpers kept at the bottom so the tests read first
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
const enc = new TextEncoder();
function room(label: string) {
  const m = codeMaster(CODE);
  return { id: bytesToHex(hkdf(sha256, m, undefined, enc.encode(`utopia/devices/v1/${label}/id`), 16)), key: hkdf(sha256, m, undefined, enc.encode(`utopia/devices/v1/${label}/key`), 32) };
}

describe("device descriptors (ADR 0042)", () => {
  const facts = { id: "local", name: "Phone", roles: ["screen" as const, "controller" as const], surfaces: ["screen" as const], input: ["touch"], screen: { w: 800, h: 400 } };
  it("keeps each device's descriptor in the ring and lists them only while the ring's MAC holds", async () => {
    const { descriptors, publish } = await import("@utopia/sync/devicekeys");
    const r = relay(), a = keep(), b = keep();
    await enable(a, CODE, r.io, "Mac");
    await join(a, b, r, "Phone");
    expect(await publish(a, r.io, { ...facts, name: "Mac" })).toBe(true);
    expect(await publish(a, r.io, { ...facts, name: "Mac" })).toBe(false); // same facts: nothing written
    expect(await publish(b, r.io, facts)).toBe(true);
    await round(a, CODE, r.io, "Mac");
    const all = descriptors(a.s), ids = Object.keys(all);
    expect(ids.length).toBe(2);
    expect(Object.values(all).map((d) => d.name).sort()).toEqual(["Mac", "Phone"]);
    const bad = structuredClone(a.s!);
    bad.ring!.devices[ids[0]].desc!.roles = ["node"]; // altered without the ring key: the ring MAC no longer holds
    expect(descriptors(bad)).toEqual({});
  });
  it("is a device.descriptor, with no presence in it", async () => {
    const { deviceDescriptor } = await import("../contracts/schemas");
    const { descriptors, publish } = await import("@utopia/sync/devicekeys");
    const r = relay(), a = keep();
    await enable(a, CODE, r.io, "Mac");
    await publish(a, r.io, facts);
    const d = Object.values(descriptors(a.s))[0];
    expect(deviceDescriptor.safeParse(d).success).toBe(true);
    expect(Object.keys(d).filter((k) => /battery|online|level/i.test(k))).toEqual([]);
  });
});
