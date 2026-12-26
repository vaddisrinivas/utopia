// Long-lived data (REVIEW lessons L5, and the owner's rule: no data loss, ever). What years of use, permission changes and half-loaded data leave behind must be
// a clear state, never a crash and never a silent loss. Every edit ever made is either the current value or a recorded conflict (`crdt.conflicts`).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { NATIVE, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => null }));
const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() } });
const { library } = await import("@utopia/device/device");

// ---- an aged store: devices that edit, delete, sync and compact over years --------------------------------------------------------------------------
type S = Record<string, any>;
const DAY = 864e5, T0 = 1_700_000_000_000, KEPT = 300 * DAY; // a conflict is kept for a year: the invariant is checked on what is younger than this
const BASE: S = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { title: "start", items: [{ id: 1, t: "a" }, { id: 2, t: "b" }, { id: 3, t: "c" }] } } };
type Step = { kind: "edit" | "drop" | "sync" | "away"; dev: number; gap: number };
const steps = fc.array(fc.record({ kind: fc.constantFrom("edit", "edit", "edit", "drop", "sync", "sync", "away"), dev: fc.nat(2), gap: fc.integer({ min: 1, max: 24 * 40 }) }), { minLength: 5, maxLength: 80 }) as fc.Arbitrary<Step[]>;

/** Edits are unique tokens on one cell (the title), so every one can be found again. Each edit knows which earlier edits its device had seen when it made it:
 *  an edit its successor had seen was replaced on purpose; an edit nobody had seen is a concurrent version, and sync must keep it as the value or as a recorded conflict. */
function age(plan: Step[], devices = 3, compact = true) {
  type Dev = { lib: S; base: S; state?: crdt.Content; at: number; seen: Set<number> };
  const devs: Dev[] = Array.from({ length: devices }, () => ({ lib: BASE, base: BASE, at: T0, seen: new Set() }));
  const edits: { id: number; dev: number; at: number; token: string; knew: Set<number> }[] = [], pushed = new Set<number>(), dropped = new Set<number>();
  let relay: { crdt: crdt.Content } | undefined, now = T0;
  const round = (di: number) => {
    const d = devs[di];
    vi.setSystemTime(now);
    const s = d.state ? crdt.load(d.state) : crdt.seed(d.base);
    crdt.edit(s, d.base, d.lib, () => d.at);
    if (relay) crdt.take(s, JSON.parse(JSON.stringify(relay)), now);
    relay = JSON.parse(JSON.stringify(crdt.wire(s, now)));
    const m = crdt.load(d.state);
    crdt.take(m, JSON.parse(JSON.stringify(crdt.wire(s, now))), now);
    if (compact) crdt.compact(m, now);
    d.state = JSON.parse(JSON.stringify(m.getMergeableContent()));
    d.lib = d.base = crdt.snapshot(m) as S;
    edits.filter((e) => e.dev === di).forEach((e) => pushed.add(e.id));
    pushed.forEach((id) => d.seen.add(id));
  };
  plan.forEach((st) => {
    now += st.gap * 36e5;
    const di = st.dev % devices, d = devs[di];
    if (st.kind === "edit") {
      const id = edits.length;
      edits.push({ id, dev: di, at: now, token: `e${id}`, knew: new Set([...d.seen, ...edits.filter((e) => e.dev === di).map((e) => e.id)]) });
      d.seen.add(id);
      d.lib = { ...d.lib, data: { n: { ...d.lib.data.n, title: `e${id}` } } };
      d.at = now;
    } else if (st.kind === "drop") {
      const gone = d.lib.data.n.items[0]?.id;
      if (gone !== undefined) (dropped.add(gone), (d.lib = { ...d.lib, data: { n: { ...d.lib.data.n, items: d.lib.data.n.items.filter((i: S) => i.id !== gone) } } }), (d.at = now));
    } else if (st.kind === "sync") round(di);
  });
  now += 36e5;
  for (let r = 0; r < 3; r++) devs.forEach((_, i) => round(i)); // everyone catches up, and the conflict records reach everyone
  const conflicts = devs.flatMap((d) => crdt.conflicts(crdt.load(d.state)));
  return { devs, edits, conflicts, now, dropped };
}
/** The invariant: every edit no later edit had seen is the current title, or a conflict that is on record. */
function noVersionLost({ devs, edits, conflicts, now }: ReturnType<typeof age>) {
  const cur = devs[0].lib.data.n.title as string, noted = new Set(conflicts.map((c) => c.other));
  for (const e of edits) {
    if (now - e.at > KEPT) continue; // a conflict older than that has expired by design
    const replaced = edits.some((x) => x.at > e.at && x.knew.has(e.id));
    if (!replaced) expect(e.token === cur || noted.has(e.token), `edit ${e.token} (device ${e.dev}) is neither the current title (${cur}) nor a recorded conflict`).toBe(true);
  }
}
const converged = (devs: ReturnType<typeof age>["devs"]) => devs.every((d) => JSON.stringify(d.lib) === JSON.stringify(devs[0].lib));

const FIVE_YEARS = () => { const [plan] = fc.sample(fc.array(fc.record({ kind: fc.constantFrom("edit", "edit", "edit", "drop", "sync", "sync", "away"), dev: fc.nat(2), gap: fc.integer({ min: 1, max: 24 * 4 }) }), { minLength: 1500, maxLength: 1500 }) as fc.Arbitrary<Step[]>, { seed: 20261212, numRuns: 1 }); return plan; };

describe("an aged store", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
  afterEach(() => void vi.useRealTimers());
  it("devices agree and deleted items stay deleted, whatever the history (random, compaction on)", () => fc.assert(fc.property(steps, (plan) => {
    const run = age(plan);
    expect(converged(run.devs)).toBe(true);
    for (const gone of run.dropped) expect(run.devs[0].lib.data.n.items.some((i: S) => i.id === gone)).toBe(false);
    return true;
  }), { numRuns: Number(process.env.FC_RUNS) || 150 }), 300_000);
  it("five years of use (1,500 steps, 3 devices, weeks away, compacting): agrees, nothing resurrected, history bounded, and smaller than keeping every tombstone", () => {
    const plan = FIVE_YEARS(), run = age(plan);
    expect(run.now - T0).toBeGreaterThan(300 * DAY);
    expect(converged(run.devs)).toBe(true);
    if (process.env.WRITE_CORPUS) writeFileSync("test/corpus/aged/five-years.json", JSON.stringify({ about: "one device's store after the five-year plan of test/longlived.test.ts (WRITE_CORPUS=1 rewrites it)", state: run.devs[0].state, snapshot: run.devs[0].lib }));
    expect(run.conflicts.length, "the history is bounded (a year, 200 entries)").toBeLessThanOrEqual(3 * 200);
    for (const gone of run.dropped) expect(run.devs[0].lib.data.n.items.some((i: S) => i.id === gone)).toBe(false);
    expect(JSON.stringify(run.devs[0].state).length).toBeLessThanOrEqual(JSON.stringify(age(plan, 3, false).devs[0].state).length * 1.01); // a byte of clock noise is not growth
  }, 300_000);
  it("an edit overwritten while its own device merges is on record", () => {
    const run = age([{ kind: "edit", dev: 0, gap: 1 }, { kind: "edit", dev: 1, gap: 1 }, { kind: "sync", dev: 1, gap: 1 }, { kind: "sync", dev: 0, gap: 1 }]);
    expect(run.devs[0].lib.data.n.title).toBe("e1");
    noVersionLost(run);
    expect(run.conflicts.map((c) => c.other)).toContain("e0");
  });
  // The rule is stronger than that (owner: no version lost, ever): an edit another device made, synced, and then lost to a newer edit that never saw it, must be on record too.
  // Today only the device whose own edit loses records it, so that edit vanishes unrecorded. Lane C1 adds conflict recording; this goes green with it, and `fails` then tells us to drop the tag.
  it("every edit ever made is the current value or a recorded conflict (the first history that breaks it, then random ones)", () => {
    noVersionLost(age([{ kind: "edit", dev: 0, gap: 1 }, { kind: "edit", dev: 1, gap: 1 }, { kind: "sync", dev: 0, gap: 1 }, { kind: "edit", dev: 1, gap: 1 }, { kind: "away", dev: 0, gap: 1 }]));
  });
  it("the same, over random histories and five years of use", () => {
    fc.assert(fc.property(steps, (plan) => (noVersionLost(age(plan)), true)), { numRuns: 100 });
    noVersionLost(age(FIVE_YEARS()));
  }, 300_000);
});

const app = (id: string): UtopiaPackage => { const p = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))); p.utopia.id = id; return p; };
beforeEach(() => { ls.clear(); secrets.clear(); });

describe("a sync round in flight", () => {
  it("does not take an app installed meanwhile away (it was dropped when the round applied what it had pulled: found by test/e2e/os.spec.ts)", async () => {
    library.setSync({ relay: "http://relay.test", code: "race-test-code-0001" });
    library.install(app("habits-one"), "");
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((r) => (release = r)), began = new Promise<void>((r) => (started = r));
    let held: { rev: number; blob: string } = { rev: 0, blob: "" }; // a relay that keeps what it is given
    const io = { get: async () => (started(), await gate, held.blob ? held : { rev: 0 }), put: async (rev: number, blob: string) => ((held = { rev: rev + 1, blob }), true) };
    const round = library.syncNear(io, "peer");
    await began; // the round has taken its copy of the library and is waiting on the network
    library.install(app("habits-two"), ""); // while the round waits for the other device
    library.save("habits-two", { habits: [{ id: "x", name: "Run" }] });
    release();
    await round;
    expect(library.ids().sort()).toEqual(["habits-one", "habits-two"]);
    expect(library.data("habits-two")).toEqual({ habits: [{ id: "x", name: "Run" }] });
  });
});

// ---- permissions over time: granted, revoked, re-granted ---------------------------------------------------------------------------------------------
const camera = Object.keys(NATIVE).find((k) => NATIVE[k] === "camera")!;
describe("permissions over time", async () => {
  const { perms, checkNative } = await import("@utopia/runtime/perms");
  const asks = (id: string, permissions: string[]) => { const p = app(id); p.utopia.permissions = ["share", ...permissions] as never; return p; /* habits shares: an app must declare what it uses */ };

  it("granted, switched off, switched on again: each state is clear and the data never moves", () => {
    library.install(asks("cam", ["camera"]), "");
    library.save("cam", { habits: [{ id: "a", name: "Keep" }] });
    library.grant("cam");
    expect(checkNative("cam", camera)).toBeNull();
    perms.allow("cam", "camera", false);
    expect(checkNative("cam", camera)).toMatch(/may not use camera: turn it on in Settings/);
    expect(library.granted("cam")).toBe(true); // the switch is not the grant
    perms.allow("cam", "camera", true);
    expect(checkNative("cam", camera)).toBeNull();
    expect(library.data("cam")).toEqual({ habits: [{ id: "a", name: "Keep" }] });
  });

  it("a revoked grant is asked for again, and the data is read back unchanged after the re-grant", () => {
    library.install(asks("cam", ["camera"]), "");
    library.save("cam", { habits: [{ id: "a", name: "Keep" }] });
    library.grant("cam");
    library.revoke("cam");
    expect(library.granted("cam")).toBe(false);
    expect(library.data("cam")).toEqual({ habits: [{ id: "a", name: "Keep" }] });
    library.grant("cam");
    expect(library.granted("cam")).toBe(true);
  });

  it("an update that asks for more takes the grant away, keeps the data, and both survive a snapshot round trip", () => {
    library.install(asks("cam", ["camera"]), "");
    library.save("cam", { habits: [{ id: "a", name: "Keep" }] });
    library.grant("cam");
    library.install(asks("cam", ["camera", "microphone"]), "");
    expect(library.granted("cam")).toBe(false);
    expect(library.data("cam")).toEqual({ habits: [{ id: "a", name: "Keep" }] });
    library.grant("cam");
    const snap = JSON.parse(JSON.stringify(library.snapshot()));
    ls.clear();
    library.apply(snap);
    expect(library.data("cam")).toEqual({ habits: [{ id: "a", name: "Keep" }] });
    expect(library.granted("cam")).toBe(false); // an app that asks for something asks on each device: the grant does not travel, the data does
  });

  it("an update that asks for less keeps the grant", () => {
    library.install(asks("cam", ["camera", "microphone"]), "");
    library.grant("cam");
    library.install(asks("cam", ["camera"]), "");
    expect(library.granted("cam")).toBe(true);
  });

  it("random grant, revoke, switch and update histories always end in a definite state with the data intact", () => {
    fc.assert(fc.property(fc.array(fc.constantFrom("grant", "revoke", "off", "on", "more", "less"), { maxLength: 40 }), (ops) => {
      ls.clear();
      library.install(asks("cam", ["camera"]), "");
      library.save("cam", { habits: [{ id: "a", name: "Keep" }] });
      for (const op of ops) {
        if (op === "grant") library.grant("cam");
        else if (op === "revoke") library.revoke("cam");
        else if (op === "off" || op === "on") perms.allow("cam", "camera", op === "on");
        else library.install(asks("cam", op === "more" ? ["camera", "microphone"] : ["camera"]), "");
        expect(typeof library.granted("cam")).toBe("boolean");
        expect(library.data("cam")).toEqual({ habits: [{ id: "a", name: "Keep" }] });
      }
      return true;
    }), { numRuns: 60 });
  });
});

// ---- partly loaded data: a missing file, a missing list, a truncated blob ----------------------------------------------------------------------------
describe("partly loaded data", () => {
  it("an id in the list whose app file is missing: the rest opens, the id is skipped, nothing throws", () => {
    library.install(app("here"), "");
    library.save("here", { habits: [{ id: "a", name: "Keep" }] });
    ls.set("utopia:apps", JSON.stringify(["ghost", "here"]));
    expect(library.all().map((p) => p.utopia.id)).toEqual(["here"]);
    expect(library.get("ghost")).toBeNull();
    expect(library.data("ghost")).toBeUndefined();
    expect(library.data("here")).toEqual({ habits: [{ id: "a", name: "Keep" }] });
    expect(() => library.snapshot()).not.toThrow();
  });

  it("a missing or garbled app list reads as no apps; the apps' own files and data stay stored", () => {
    library.install(app("here"), "");
    library.save("here", { habits: [{ id: "a", name: "Keep" }] });
    for (const bad of [undefined, "", "{", "null", "7", '{"a":1}']) {
      if (bad === undefined) ls.delete("utopia:apps"); else ls.set("utopia:apps", bad);
      expect(() => library.ids()).not.toThrow();
      expect(() => library.all()).not.toThrow();
      expect(() => library.snapshot()).not.toThrow();
    }
    expect(ls.get("utopia:data:here")).toContain("Keep"); // not deleted by reading
  });

  it("an app's data that is garbage reads as empty and is not overwritten by reading", () => {
    library.install(app("here"), "");
    ls.set("utopia:data:here", "{\"habits\": [{\"id\"");
    expect(library.data("here")).toBeUndefined();
    expect(ls.get("utopia:data:here")).toBe("{\"habits\": [{\"id\"");
  });

  it("a truncated or damaged sync blob is refused with an error, at every cut, and the CRDT store is untouched", async () => {
    const { seal, open } = await import("@utopia/runtime/session/sync");
    const sent = JSON.parse(JSON.stringify(crdt.wire(crdt.seed(BASE), T0))), key = new Uint8Array(32).fill(7), blob = seal(key, sent, "id", 1);
    for (let n = 0; n < blob.length; n++) expect(() => open(key, blob.slice(0, n), "id", 1), `cut at ${n}`).toThrow();
    // Past the 8 characters of the format tag, every one is another hex digit in turn: always other bytes, whatever the random nonce made them.
    for (let i = 8; i < blob.length; i++) expect(() => open(key, blob.slice(0, i) + (parseInt(blob[i]!, 16) ^ 1).toString(16) + blob.slice(i + 1), "id", 1), `changed at ${i}`).toThrow();
    // The tag only names the format and is not authenticated: a damaged one is refused, or opens as exactly what was sealed.
    for (let i = 0; i < 8; i++) for (const c of "0123456789abcdef") {
      let got: unknown;
      try { got = open(key, blob.slice(0, i) + c + blob.slice(i + 1), "id", 1); } catch { continue; }
      expect(got).toEqual(sent);
    }
    expect(open(key, blob, "id", 1)).toEqual(sent);
  });

  it("a damaged remote CRDT payload is refused or ignored whole: the local store keeps every cell", () => {
    const s = crdt.seed(BASE), before = JSON.stringify(crdt.snapshot(s));
    for (const bad of [null, 7, "x", [], {}, { crdt: null }, { crdt: [] }, { crdt: [[], []] }, { v: 99 }]) {
      try { crdt.take(s, bad as never, T0); } catch (e) { expect(e).toBeInstanceOf(Error); }
      expect(JSON.stringify(crdt.snapshot(s))).toBe(before);
    }
  });
});

// ---- the golden corpus: stores as they were left, replayed (test/corpus/aged, test/corpus/partial) ---------------------------------------------------
describe("stores from the corpus", () => {
  it("an aged store (five years, compacted) loads to the snapshot it held, merges with itself unchanged, and takes its own edits back", () => {
    const f = JSON.parse(readFileSync("test/corpus/aged/five-years.json", "utf8")) as { state: crdt.Content; snapshot: S };
    const s = crdt.load(f.state);
    expect(crdt.snapshot(s)).toEqual(f.snapshot);
    crdt.take(s, JSON.parse(JSON.stringify(crdt.wire(s, T0 + 1900 * DAY))), T0 + 1900 * DAY);
    expect(crdt.snapshot(s)).toEqual(f.snapshot);
    crdt.compact(s, T0 + 2000 * DAY);
    expect(crdt.snapshot(s)).toEqual(f.snapshot);
  });
  const partial = readdirSync("test/corpus/partial").filter((f) => f.endsWith(".json")).sort();
  it("the corpus holds the partly loaded shapes", () => expect(partial.length).toBeGreaterThanOrEqual(4));
  it.each(partial)("%s ends in a clear state: nothing throws and what is readable is read", (f) => {
    const c = JSON.parse(readFileSync(`test/corpus/partial/${f}`, "utf8")) as { ls: Record<string, string>; ids: string[]; data: Record<string, unknown> };
    ls.clear();
    for (const [k, v] of Object.entries(c.ls)) ls.set(k, v);
    expect(library.ids()).toEqual(c.ids);
    expect(() => library.all()).not.toThrow();
    expect(() => library.snapshot()).not.toThrow();
    for (const [id, d] of Object.entries(c.data)) (d === null ? expect(library.data(id)).toBeUndefined() : expect(library.data(id)).toEqual(d)); // null: nothing readable, said so
  });
});
