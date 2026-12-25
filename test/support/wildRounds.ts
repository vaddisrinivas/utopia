// Devices over the real sealed round (syncCrdt) and a relay in memory, for the wild scenarios of group B. Each keeps what device.ts keeps: what the person
// has, the base of the last round and the store. A round that dies keeps only what the person has. Call `clock()` in beforeEach.
import { expect, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { space, syncCrdt, type Io } from "@utopia/runtime/session/sync";

export type S = Record<string, any>;
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v));
export const clock = () => void vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
export const pass = (ms = 1000) => void vi.setSystemTime(Date.now() + ms);
/** A repeatable run: the same seed gives the same numbers, and the seed is printed. */
export function random(seed: number) {
  console.log(`seed ${seed}`);
  let n = seed;
  return (k: number) => ((n = (n * 1103515245 + 12345) & 0x7fffffff) >> 8) % k;
}
export const shuffled = <T>(r: (k: number) => number, list: T[]) => list.map((x) => [r(1 << 20), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

export function mailbox() {
  const m = { rev: 0, blob: undefined as string | undefined, io: undefined as unknown as Io };
  m.io = { get: async () => ({ rev: m.rev, blob: m.blob }), put: async (rev, blob) => (rev === m.rev ? (m.rev++, (m.blob = blob), true) : false) };
  return m;
}
const key = space("wild-rounds-test-code");

export function device(start: S) {
  const d = {
    lib: json(start), base: json(start), state: undefined as crdt.Content | undefined, at: Date.now(),
    change(f: (data: S) => void) { pass(); const lib = json(d.lib); f(lib.data.n); d.lib = lib; d.at = Date.now(); },
    async sync(io: Io) {
      pass();
      const store = d.state ? crdt.load(json(d.state)) : crdt.seed(d.base);
      crdt.edit(store, d.base, d.lib, () => d.at);
      await syncCrdt(io, key, store);
      d.state = json(store.getMergeableContent());
      d.base = crdt.snapshot(store) as S;
      d.lib = json(d.base);
    },
    clashes: () => (d.state ? crdt.open(crdt.load(json(d.state))) : []),
    /** Shown, or offered as the other side of a clash: the person can get at it. */
    finds: (text: string) => (JSON.stringify(d.lib) + JSON.stringify(d.clashes())).includes(text),
  };
  return d;
}
export type Device = ReturnType<typeof device>;
/** Twice round, so everyone has what everyone sent. */
export async function settle(io: Io, devs: Device[]) {
  for (const d of [...devs, ...devs]) await d.sync(io);
}
/** The promises every device must keep once all have met: the same everywhere, everything typed findable, no row twice, nothing readable on the relay. */
export function promises(devs: Device[], box: ReturnType<typeof mailbox>, typed: string[], what: string) {
  for (const [i, d] of devs.entries()) {
    expect(d.lib, `${what}: device ${i} differs`).toEqual(devs[0].lib);
    for (const t of typed) expect(d.finds(t), `${what}: device ${i} lost ${t}`).toBe(true);
    const twice = (v: unknown): void => {
      if (Array.isArray(v)) { const ids = v.map((x) => (x as S)?.id).filter((x) => x !== undefined); expect(new Set(ids).size, `${what}: a row twice`).toBe(ids.length); }
      if (v && typeof v === "object") Object.values(v).forEach(twice);
    };
    twice(d.lib.data);
  }
  for (const t of typed) expect(box.blob, `${what}: the relay can read ${t}`).not.toContain(t);
}
