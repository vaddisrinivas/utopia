// @no-shell
// Second attack, keys (ADR 0168). Each case states the promise; a red one is an attack that succeeds. The relay is a map with compare-and-swap.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { addRecovery, answer, approve, confirm, contentKeys, devices, enable, matchFor, openNote, pendMatch, recover, recoveryNote, recoveryStale, requests, revoke, round, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { open, seal, setRoot, type Space } from "@utopia/runtime/session/sync";
import { reseal } from "@utopia/sync/reseal";
import { pack, unpack } from "@utopia/sync/sealed";
import type { Store } from "@utopia/sync/folder";
import { shaHex } from "@utopia/util/hash";

const T = 1_800_000_000_000, DAY = 864e5, CODE = "attack2-code-aaaa-bbbb";
beforeEach(() => void (vi.useFakeTimers({ toFake: ["Date"], now: T }), setRoot(CODE)));
afterEach(() => void vi.useRealTimers());

type Box = { rev: number; blob?: string };
const relay = () => {
  const boxes = new Map<string, Box>(), spaces = new Map<string, Space>();
  const io: Rooms = (s) => {
    spaces.set(s.id, s);
    const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
    return { get: async () => ({ rev: b.rev, blob: b.blob }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
  };
  return { boxes, spaces, io };
};
type K = Keep & { s: State | null };
const keep = (): K => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
type Relay = ReturnType<typeof relay>;
async function join(a: K, b: K, r: Relay, name: string) {
  await round(b, CODE, r.io, name);
  const ask = (await requests(a.s!, r.io)).find((q) => q.id === b.s!.id)!;
  await approve(a, r.io, ask.id);
  await round(b, CODE, r.io, name);
  confirm(b, matchFor(a.s!, ask.id));
  expect(await round(b, CODE, r.io, name)).toBe("on");
}
/** Three devices of one person: the Mac, the phone that gets stolen, a tablet. */
async function three() {
  const r = relay(), mac = keep(), phone = keep(), tablet = keep();
  await enable(mac, CODE, r.io, "Mac");
  await join(mac, phone, r, "Phone");
  await join(mac, tablet, r, "Tablet");
  await round(mac, CODE, r.io, "Mac");
  return { r, mac, phone, tablet };
}
const current = (k: K) => Buffer.from(contentKeys(k.s, CODE)[0]!).toString("hex");
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const names = (k: K) => devices(k.s).map((d) => d.name).sort();
type Packet = { book: { notes: unknown[]; outs: unknown[] }; old: string[] };
/** The boxes that hold what `want` says, opened with their own seal. */
function boxes<T>(r: Relay, want: (v: Record<string, unknown>) => boolean) {
  const all: { s: Space; b: Box; v: T }[] = [];
  for (const [id, s] of r.spaces) {
    const b = r.boxes.get(id)!;
    try { const v = open(s.key, b.blob!, s.id, b.rev) as Record<string, unknown>; if (want(v)) all.push({ s, b, v: v as T }); } catch { /* another box */ }
  }
  return all;
}
/** The list's place for the content key `k` now holds. */
function listBox(r: Relay, k: K) {
  const of = (what: string, n: number) => hkdf(sha256, Buffer.from(k.s!.key!, "hex"), undefined, new TextEncoder().encode(`utopia/devices/v2/place/${what}`), n);
  const s: Space = { id: Buffer.from(of("id", 16)).toString("hex"), key: of("key", 32) }, b = r.boxes.get(s.id)!;
  const v = open(s.key, b.blob!, s.id, b.rev) as Packet;
  expect(v.book, "the list's place was not found").toBeTruthy();
  return { s, b, v };
}
const junk = async (r: Relay, x: { s: Space; b: Box }) => { const was = x.b.blob; expect(await r.io(x.s).put(x.b.rev, "00".repeat(80))).toBe(true); expect(x.b.blob).not.toBe(was); };
/** A try with a recovery key: what it got, and that it was turned away for the key and not for something else. */
async function tries(text: string, r: Relay) {
  const thief = keep(), said = await recover(thief, text, r.io, "Thief").then(() => "", (e: Error) => e.message);
  if (said) expect(said).toMatch(/recovery/i);
  return thief.s ? hexes(thief) : [];
}

describe("a removed device, with the sync code and what it kept", () => {
  it("cannot stop the next device from being removed: junk over the list's place", async () => {
    const { r, mac, phone, tablet } = await three();
    await revoke(mac, r.io, phone.s!.id);
    await junk(r, listBox(r, mac));
    await round(mac, CODE, r.io, "Mac");
    await revoke(mac, r.io, tablet.s!.id);
    expect(names(mac)).toEqual(["Mac"]);
    expect(listBox(r, mac).v.book.outs.length).toBeGreaterThan(0); // its own is put back
  });
  it("cannot open what is written afterwards, also if it had made the recovery key", async () => {
    const { r, mac, phone } = await three();
    await round(phone, CODE, r.io, "Phone");
    const printed = await addRecovery(phone, r.io); // the stolen, unlocked phone: any device may make one
    await round(mac, CODE, r.io, "Mac");
    await revoke(mac, r.io, phone.s!.id);
    expect(await tries(printed, r)).not.toContain(current(mac));
  });
  it("cannot take the recovery key's way back from its owner", async () => {
    const { r, mac, phone } = await three();
    const printed = await addRecovery(mac, r.io);
    await revoke(mac, r.io, phone.s!.id);
    const notes = boxes(r, (v) => typeof v.sealed === "string" && typeof v.m === "string");
    expect(notes.length).toBeGreaterThan(0);
    for (const x of notes) await junk(r, x);
    later(36e5); // the next look after the boxes
    await round(mac, CODE, r.io, "Mac"); // the owner syncs as usual
    await expect(recover(keep(), printed, r.io, "New laptop")).resolves.toBe(CODE);
  });
  it("two devices removing each other at once: both removals go through, the third is asked about both", async () => {
    const { r, mac, phone, tablet } = await three();
    later(20 * DAY); // whom the Mac let in lately would go along with it
    await round(phone, CODE, r.io, "Phone");
    await Promise.all([revoke(mac, r.io, phone.s!.id), revoke(phone, r.io, mac.s!.id)]);
    expect(current(mac)).not.toBe(current(phone));
    await round(mac, CODE, r.io, "Mac"); // each hands its own removal on
    await round(phone, CODE, r.io, "Phone");
    expect(await round(tablet, CODE, r.io, "Tablet")).toBe("held");
    expect(tablet.s!.ask!.map((q) => q.name).sort()).toEqual(["Mac", "Phone"]);
    const q = tablet.s!.ask!.find((x) => x.by === mac.s!.id)!;
    answer(tablet, q.by, true, q.outs);
    expect(await round(tablet, CODE, r.io, "Tablet")).toBe("on");
    expect(current(tablet)).toBe(current(mac));
    expect(names(tablet)).toEqual(["Mac", "Tablet"]);
  });
});

describe("a wrong clock", () => {
  it("a device eight days behind can still ask to join", async () => {
    const r = relay(), mac = keep(), phone = keep();
    await enable(mac, CODE, r.io, "Mac");
    await round(phone, CODE, r.io, "Phone", T - 8 * DAY);
    await round(mac, CODE, r.io, "Mac"); // its own look is what drops old requests
    expect((await requests(mac.s!, r.io)).map((q) => q.name)).toEqual(["Phone"]);
  });
});

/** A folder in memory; `cut` makes the n-th write leave half its bytes and fail. */
function folder() {
  const files = new Map<string, Uint8Array>(), enc = new TextEncoder(), dec = new TextDecoder();
  const st = { cut: Infinity, writes: 0 };
  const put = (n: string, b: Uint8Array) => { if (++st.writes === st.cut) { files.set(n, b.slice(0, b.length >> 1)); throw new Error("cut"); } files.set(n, b); };
  const s = { name: `mem-${Math.random()}`, list: async () => [...files.keys()], read: async (n: string) => (files.has(n) ? dec.decode(files.get(n)!) : null), readBytes: async (n: string) => files.get(n) ?? null,
    write: async (n: string, t: string) => put(n, enc.encode(t)), writeBytes: async (n: string, b: Uint8Array) => put(n, b), remove: async (n: string) => void files.delete(n) } as unknown as Store;
  return { files, st, s };
}
const oldKey = new Uint8Array(32).fill(1), newKey = new Uint8Array(32).fill(2);
const photo = new TextEncoder().encode("the photo"), nameOf = (b: Uint8Array) => `f-notes-${shaHex(b, 16)}.jpg`;
const o = { me: "aa", devices: ["aa"], backups: false };

describe("files moving to the new key", () => {
  it("cut at any write, the file still opens and the next run finishes", async () => {
    for (let cut = 1; cut <= 2; cut++) {
      const f = folder(), n = nameOf(photo);
      f.files.set(n, pack(oldKey, n, photo));
      f.st.cut = cut;
      await reseal(f.s, [newKey, oldKey], o).catch(() => undefined);
      expect(f.st.writes, "the cut never happened").toBeGreaterThanOrEqual(cut);
      await reseal(f.s, [newKey, oldKey], o);
      expect([...f.files.keys()]).toEqual([n]);
      expect(unpack([newKey], n, f.files.get(n)!)!.data).toEqual(photo);
    }
  });
  it("what the removed device planted under its old key is not given the new one", async () => {
    const f = folder(), n = nameOf(photo), planted = new TextEncoder().encode("not the photo");
    f.files.set(n, pack(oldKey, n, planted)); // a media file is named by its bytes: these are other bytes
    await reseal(f.s, [newKey, oldKey], o);
    let under: Uint8Array | undefined;
    try { under = unpack([newKey], n, f.files.get(n)!)!.data; } catch { /* left under the old key: good */ }
    expect(under).not.toEqual(planted);
  });
});

const hexes = (k: K) => contentKeys(k.s, CODE).map((x) => Buffer.from(x).toString("hex"));
describe("when the repair arrives", () => {
  it("a place spoiled before this device looked is repaired by a sync: removal and joining work again", async () => {
    const { r, mac, phone } = await three(), laptop = keep();
    await junk(r, listBox(r, mac));
    await round(mac, CODE, r.io, "Mac");
    await revoke(mac, r.io, phone.s!.id);
    await join(mac, laptop, r, "Laptop");
    expect(current(laptop)).toBe(current(mac));
  });
});

describe("who may join", () => {
  it("a device the stolen phone lets in while it is being removed gets nothing new", async () => {
    const { r, mac, phone } = await three(), mole = keep();
    await round(phone, CODE, r.io, "Phone");
    await round(mole, CODE, r.io, "Mole");
    const ask = (await requests(phone.s!, r.io)).find((q) => q.id === mole.s!.id)!;
    await approve(phone, r.io, ask.id); // the Mac's screen, drawn before this, does not show it
    await revoke(mac, r.io, phone.s!.id);
    await round(mole, CODE, r.io, "Mole").catch(() => undefined);
    expect(mole.s!.pend, "the phone's answer never reached the mole").toBeTruthy();
    confirm(mole, pendMatch(mole.s!)); // as the mole itself would do
    await round(mole, CODE, r.io, "Mole").catch(() => undefined);
    expect(hexes(mole)).not.toContain(current(mac));
  });
});

describe("old lists played back", () => {
  it("cannot bring a replaced recovery key back", async () => {
    const { r, mac, phone } = await three();
    const seen = await addRecovery(mac, r.io), saved = listBox(r, mac).v; // someone with the code keeps a copy of the list
    expect(saved.book.notes.length).toBeGreaterThan(2);
    await addRecovery(mac, r.io); // the paper was seen: a new key
    const { s, b, v } = listBox(r, mac);
    expect(await r.io(s).put(b.rev, seal(s.key, { ...v, book: { ...v.book, notes: [...v.book.notes, ...saved.book.notes] } }, s.id, b.rev + 1))).toBe(true);
    await round(mac, CODE, r.io, "Mac");
    await revoke(mac, r.io, phone.s!.id);
    expect(await tries(seen, r)).not.toContain(current(mac));
  });
});

describe("recovery keys", () => {
  it("a replaced key no longer lets anyone in", async () => {
    const { r, mac } = await three();
    const old = await addRecovery(mac, r.io);
    await addRecovery(mac, r.io);
    expect(await tries(old, r)).not.toContain(current(mac));
  });
  it("typed in on a phone that is removed later, it opens nothing new", async () => {
    const { r, mac } = await three(), phone = keep();
    const printed = await addRecovery(mac, r.io);
    await recover(phone, printed, r.io, "Borrowed phone");
    expect(current(phone)).toBe(current(mac));
    await round(mac, CODE, r.io, "Mac");
    await revoke(mac, r.io, phone.s!.id);
    expect(await tries(printed, r)).not.toContain(current(mac)); // the phone kept what was typed into it
  });
  it("an old key opens the backups of its time and no later one; after removing the phone that knew it, the owner is told", async () => {
    const { r, mac, phone } = await three();
    const old = await addRecovery(mac, r.io), then = recoveryNote(mac.s)!;
    await revoke(mac, r.io, phone.s!.id);
    expect(recoveryStale(mac.s)).toBe(true);
    await addRecovery(mac, r.io);
    expect(openNote(old, then)?.keys.length).toBeGreaterThan(0);
    expect(openNote(old, recoveryNote(mac.s)!)).toBeUndefined();
  });
});

describe("two removals at once", () => {
  it("of different devices: both go through, each is asked about the other's, then one key and neither listed", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = keep();
    await join(mac, laptop, r, "Laptop");
    await round(tablet, CODE, r.io, "Tablet");
    await Promise.all([revoke(mac, r.io, phone.s!.id), revoke(tablet, r.io, laptop.s!.id)]);
    for (const [a, b, n] of [[mac, tablet, "Mac"], [tablet, mac, "Tablet"]] as const) {
      expect(await round(a, CODE, r.io, n)).toBe("held");
      const q = a.s!.ask!.find((x) => x.by === b.s!.id)!;
      answer(a, q.by, true, q.outs);
    }
    for (let i = 0; i < 3; i++) { await round(mac, CODE, r.io, "Mac"); await round(tablet, CODE, r.io, "Tablet"); }
    expect(current(mac)).toBe(current(tablet));
    expect(names(mac)).toEqual(["Mac", "Tablet"]);
    expect(names(tablet)).toEqual(["Mac", "Tablet"]);
  });
});

describe("what was still open", () => {
  it("a relay that shows each device another state of its boxes never moves one unasked (300 histories)", async () => {
    const { r, mac, phone, tablet } = await three();
    const seen: Map<string, Box>[] = [], snap = () => void seen.push(new Map([...r.boxes].map(([k, b]) => [k, { ...b }])));
    snap();
    await revoke(mac, r.io, phone.s!.id);
    snap();
    later(36e5);
    await round(mac, CODE, r.io, "Mac");
    await round(phone, CODE, r.io, "Phone");
    snap();
    const before = structuredClone(tablet.s!), all = [...new Set(seen.flatMap((m) => [...m.keys()]))];
    let x = 7, asked = 0;
    const pick = () => seen[(x = (x * 48271) % 2147483647) % seen.length]!;
    for (let n = 0; n < 300; n++) {
      const view = new Map(all.flatMap((id) => { const b = pick().get(id); return b ? [[id, { ...b }] as const] : []; }));
      const io: Rooms = (s) => ({ get: async () => ({ ...(view.get(s.id) ?? { rev: 0 }) }), put: async (rev, blob) => (view.get(s.id)?.rev ?? 0) === rev && !!view.set(s.id, { rev: rev + 1, blob }) });
      const t = keep();
      t.set(structuredClone(before));
      const got = await round(t, CODE, io, "Tablet");
      expect(["on", "held"], `history ${n}`).toContain(got);
      expect(t.s!.key, `history ${n}: moved to another key unasked`).toBe(before.key);
      expect(t.s!.f, `history ${n}: followed unasked`).toEqual([]);
      expect(devices(t.s).length, `history ${n}: the list changed unasked`).toBe(3);
      if (got === "held") asked++;
    }
    expect(asked, "no history showed the removal").toBeGreaterThan(0);
  }, 120000);
  it("moving the files to the new key, cut at every write: after each cut and after the next run every file opens", async () => {
    const all = Array.from({ length: 5 }, (_, i) => new TextEncoder().encode(`photo ${i}`));
    const start = () => { const f = folder(); for (const d of all) f.files.set(nameOf(d), pack(oldKey, nameOf(d), d)); return f; };
    const opens = (f: ReturnType<typeof folder>, when: string) => {
      for (const d of all) {
        const n = nameOf(d), at = [n, `.moving-${o.me}-${n}`].some((c) => { try { return !!f.files.get(c) && Buffer.from(unpack([newKey, oldKey], n, f.files.get(c)!)!.data).equals(Buffer.from(d)); } catch { return false; } });
        expect(at, `${when}: ${n}`).toBe(true);
      }
    };
    const whole = start();
    await reseal(whole.s, [newKey, oldKey], o);
    expect(whole.st.writes).toBeGreaterThan(all.length);
    for (let cut = 1; cut <= whole.st.writes; cut++) {
      const f = start();
      f.st.cut = cut;
      await expect(reseal(f.s, [newKey, oldKey], o)).rejects.toThrow();
      opens(f, `cut ${cut}`);
      await reseal(f.s, [newKey, oldKey], o);
      opens(f, `run after cut ${cut}`);
    }
  });
});
