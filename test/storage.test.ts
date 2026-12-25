// @no-shell
// Web storage: big keys in IndexedDB behind an in-memory mirror, a one-time move out of localStorage, failed saves reaching a listener, and tabs kept in step.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const idb = vi.hoisted(() => ({ m: new Map<string, string>(), broken: false, full: false, slow: false }));
vi.mock("idb-keyval", () => {
  const open = () => (idb.broken ? Promise.reject(new Error("no IndexedDB")) : Promise.resolve());
  const put = (k: string, v: string) => (idb.full ? Promise.reject(Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError" })) : (idb.slow ? new Promise<void>((r) => setTimeout(r, 20)) : Promise.resolve()).then(() => void idb.m.set(k, v)));
  return {
    createStore: () => () => undefined,
    entries: () => open().then(() => [...idb.m]),
    setMany: (kv: [string, string][]) => open().then(() => Promise.all(kv.map(([k, v]) => put(k, v)))),
    get: (k: string) => Promise.resolve(idb.m.get(k)),
    set: (k: string, v: string) => put(k, v),
    del: (k: string) => Promise.resolve(void idb.m.delete(k)),
    clear: () => Promise.resolve(idb.m.clear()),
  };
});
const { UserError } = await import("@utopia/util/say");
const { big, mirror, onChanged, onSaveFailed, saveFailed } = await import("@utopia/sync/storage");

/** BroadcastChannel between mirrors in one process: never back to the sender, a task later, or held to arrive late. */
let open: Channel[] = [], held: (() => void)[] | null = null;
class Channel {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    open.push(this);
  }
  postMessage(data: unknown) {
    for (const c of open.filter((c) => c !== this && c.name === this.name)) {
      const go = () => c.onmessage?.({ data });
      if (held) held.push(go);
      else setTimeout(go);
    }
  }
}
/** Web Locks: one holder at a time, first come first served. */
const lockManager = () => {
  let last: Promise<unknown> = Promise.resolve();
  return { request: (_: string, f: () => Promise<unknown>) => { const p = last.then(f); last = p.catch(() => undefined); return p; } };
};

/** A browser's localStorage: strings only, with key(i) and length. */
const local = (init: Record<string, string> = {}, quota = Infinity) => {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k.length + v.length > quota) throw Object.assign(new Error("Setting the value exceeded the quota."), { name: "QuotaExceededError" });
      m.set(k, String(v));
    },
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  } as Storage & { m: Map<string, string> };
};
const tick = () => new Promise((r) => setTimeout(r));
const settle = () => new Promise((r) => setTimeout(r, 80)); // past the 50 ms that gathers a burst of changes into one reload

beforeEach(() => {
  Object.assign(idb, { m: new Map(), broken: false, full: false, slow: false });
  open = [];
  held = null;
  vi.stubGlobal("BroadcastChannel", Channel);
  vi.stubGlobal("navigator", { locks: lockManager() });
});
afterEach(() => vi.unstubAllGlobals());

describe("a start that couldn't open IndexedDB", () => {
  it("does not lose what IndexedDB held when the next start brings its saves across", async () => {
    idb.m.set("utopia:data:notes", '{"pages":[1,2,3]}');
    const real = local();
    idb.broken = true;
    (await mirror(real)).setItem("utopia:data:notes", '{"pages":[4]}');
    idb.broken = false;
    const s = await mirror(real);
    expect(s.getItem("utopia:data:notes")).toBe('{"pages":[4]}');
    expect(s.getItem("utopia:bad:utopia:data:notes")).toBe('{"pages":[1,2,3]}'); // where an export of unreadable keys finds it
  });
});

describe("which keys move to IndexedDB", () => {
  it("apps, their data, the repo, sync bases, the inbox and history; never the settings read before first paint", () => {
    ["utopia:pkg:notes", "utopia:data:notes", "utopia:history:notes", "utopia:repo", "utopia:syncBase", "utopia:unsent", "utopia:folderBase", "utopia:inbox"].forEach((k) => expect(big(k)).toBe(true));
    ["utopia:theme", "utopia:lock", "utopia:home", "utopia:inboxSeen", "utopia:apps", "utopia:sync", "utopia:dav", "utopia:signer:notes", "utopia:repos", "other"].forEach((k) => expect(big(k)).toBe(false));
  });
});

describe("the mirror", () => {
  it("reads and writes synchronously, keeps big keys out of localStorage, and survives a reload", async () => {
    const real = local({ "utopia:lock": '{"app":"notes"}' });
    const s = await mirror(real);
    s.setItem("utopia:data:notes", '{"pages":[1]}');
    s.setItem("utopia:home", "list");
    expect(s.getItem("utopia:data:notes")).toBe('{"pages":[1]}'); // right away, before IndexedDB answers
    expect(real.m.has("utopia:data:notes")).toBe(false);
    expect(real.getItem("utopia:home")).toBe("list");
    await tick();
    expect(idb.m.get("utopia:data:notes")).toBe('{"pages":[1]}');

    const again = await mirror(real); // a reload
    expect(again.getItem("utopia:data:notes")).toBe('{"pages":[1]}');
    expect(again.getItem("utopia:lock")).toBe('{"app":"notes"}');
    again.removeItem("utopia:data:notes");
    await tick();
    expect(again.getItem("utopia:data:notes")).toBeNull();
    expect(idb.m.has("utopia:data:notes")).toBe(false);
    expect([...Array(again.length)].map((_, i) => again.key(i)).sort()).toEqual(["utopia:home", "utopia:lock"]);
  });

  it("after a failed save, a delete doesn't reach IndexedDB: a recovery copy that didn't land can't be followed by the delete it guarded", async () => {
    const real = local({}), seen: unknown[] = [], off = onSaveFailed((e) => seen.push(e)); // the banner hears it (and the next test doesn't)
    const s = await mirror(real);
    s.setItem("utopia:data:notes", '{"pages":[1]}');
    await tick();
    idb.full = true;
    s.setItem("utopia:history:notes", '[{"why":"Before Reset"}]'); // the recovery copy (History, in IndexedDB): refused by a full quota
    s.removeItem("utopia:data:notes"); // the delete it was guarding
    await tick();
    idb.full = false;
    expect(s.getItem("utopia:data:notes")).toBeNull(); // this visit: gone, as asked
    expect((await mirror(real)).getItem("utopia:data:notes")).toBe('{"pages":[1]}'); // a reload: still there, nothing lost
    expect(seen).toHaveLength(1);
    off();
  });

  it("moves an older version's localStorage data across once, then deletes it there", async () => {
    const real = local({ "utopia:apps": '["notes"]', "utopia:pkg:notes": '{"name":"Notes"}', "utopia:data:notes": '{"pages":[]}', "utopia:inbox": "[]", "utopia:inboxSeen": "5", "utopia:lock": "null" });
    const s = await mirror(real);
    expect([...real.m.keys()].sort()).toEqual(["utopia:apps", "utopia:inboxSeen", "utopia:lock"]);
    expect(Object.fromEntries(idb.m)).toEqual({ "utopia:pkg:notes": '{"name":"Notes"}', "utopia:data:notes": '{"pages":[]}', "utopia:inbox": "[]" });
    expect(s.getItem("utopia:pkg:notes")).toBe('{"name":"Notes"}');
    expect(s.getItem("utopia:apps")).toBe('["notes"]');
    expect((await mirror(real)).getItem("utopia:data:notes")).toBe('{"pages":[]}'); // the next start finds it in IndexedDB
  });

  it("keeps everything in localStorage when IndexedDB can't be used", async () => {
    idb.broken = true;
    const real = local({ "utopia:data:notes": "{}" });
    const s = await mirror(real);
    expect(s.getItem("utopia:data:notes")).toBe("{}");
    s.setItem("utopia:pkg:a", "1");
    expect(real.getItem("utopia:pkg:a")).toBe("1");
  });

  it("doesn't delete old data when copying it into IndexedDB fails", async () => {
    idb.full = true;
    const real = local({ "utopia:data:notes": "{}" });
    await mirror(real);
    expect(real.getItem("utopia:data:notes")).toBe("{}");
  });
});

describe("a failed save reaches the banner", () => {
  it("an IndexedDB write over quota", async () => {
    const seen: unknown[] = [];
    const off = onSaveFailed((e) => seen.push(e));
    const s = await mirror(local());
    idb.full = true;
    s.setItem("utopia:data:big", "x".repeat(100));
    expect(s.getItem("utopia:data:big")).toHaveLength(100); // still in memory for this session
    await tick();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeInstanceOf(UserError); // QUOTA1: a full quota reaches the banner as a UserError that says what to do
    expect((seen[0] as Error).message).toMatch(/Storage is full/);
    off();
  });

  it("a full localStorage doesn't throw at the caller", async () => {
    const seen: unknown[] = [];
    const off = onSaveFailed((e) => seen.push(e));
    const s = await mirror(local({}, 10));
    expect(() => s.setItem("utopia:home", "springboard")).not.toThrow();
    expect(seen).toHaveLength(1);
    off();
  });

  it("one that happened before anyone listened still shows", () => {
    saveFailed(new Error("database or disk is full"));
    const seen: unknown[] = [];
    const off = onSaveFailed((e) => seen.push(e)); // the banner mounts after the failure
    expect(String(seen[0])).toMatch(/disk is full/);
    saveFailed(new Error("again"));
    expect(seen).toHaveLength(2);
    off();
  });
});

describe("a page left right after a save", () => {
  it("the next page reads the save (TIMING1): a slow IndexedDB write is waited for, not read around", async () => {
    const real = local();
    const a = await mirror(real);
    idb.slow = true;
    a.setItem("utopia:data:habits", '{"habits":[1]}'); // tap Add, navigate at once
    const b = await mirror(real); // the next page start
    expect(b.getItem("utopia:data:habits")).toBe('{"habits":[1]}');
  });
  it("several saves in a row all reach IndexedDB in order", async () => {
    const a = await mirror(local());
    idb.slow = true;
    a.setItem("utopia:data:x", "1"); a.setItem("utopia:data:x", "2"); a.removeItem("utopia:data:y");
    await settle();
    expect(idb.m.get("utopia:data:x")).toBe("2");
  });
});

describe("two tabs", () => {
  const k = "utopia:data:habits";
  const tabs = async () => { const real = local(); return [await mirror(real), await mirror(real)] as const; }; // one site: one localStorage, one IndexedDB

  it("an edit in one shows in the other, whose next save keeps it", async () => {
    const [a, b] = await tabs();
    let reloads = 0;
    const off = onChanged(() => reloads++);
    a.setItem(k, '{"items":["walk"]}');
    await settle();
    expect(b.getItem(k)).toBe('{"items":["walk"]}');
    expect(reloads).toBe(1); // the app screen reloads its data
    b.setItem(k, '{"items":["walk","read"]}'); // B's screen had reloaded, so its save carries A's item
    await settle();
    for (const s of [a, b]) expect(s.getItem(k)).toBe('{"items":["walk","read"]}');
    expect(idb.m.get(k)).toBe('{"items":["walk","read"]}');
    expect(reloads).toBe(2);
    b.setItem(k, '{"items":["walk","read"]}'); // the same value again: nothing to reload
    await settle();
    expect(reloads).toBe(2);
    off();
  });

  it("a removal and a clear reach the other tab", async () => {
    const [a, b] = await tabs();
    a.setItem(k, "{}");
    a.setItem("utopia:pkg:habits", "{}");
    await settle();
    b.removeItem(k);
    await settle();
    expect(a.getItem(k)).toBeNull();
    expect(a.getItem("utopia:pkg:habits")).toBe("{}");
    b.clear();
    await settle();
    expect(a.getItem("utopia:pkg:habits")).toBeNull();
    expect(idb.m.size).toBe(0);
  });

  it("news of an older write never rolls back a newer one", async () => {
    const [a, b] = await tabs();
    held = [];
    a.setItem(k, "1"); // lands; its message is slow
    await tick();
    b.setItem(k, "2"); // lands after
    await tick();
    const late = held;
    held = null;
    late.forEach((go) => go());
    await settle();
    expect([a.getItem(k), b.getItem(k), idb.m.get(k)]).toEqual(["2", "2", "2"]);
  });

  it("a write still waiting for the lock beats news that arrives meanwhile", async () => {
    const [a, b] = await tabs();
    held = [];
    a.setItem(k, "1");
    await tick();
    let release!: () => void;
    void navigator.locks.request("utopia:storage", () => new Promise<void>((r) => (release = r))); // a third tab is writing
    b.setItem(k, "2");
    const late = held;
    held = null;
    late.forEach((go) => go()); // A's news reaches B before B's write lands
    await tick();
    expect(b.getItem(k)).toBe("2");
    expect(idb.m.get(k)).toBe("1"); // B's write waits its turn...
    release();
    await settle();
    expect([a.getItem(k), b.getItem(k), idb.m.get(k)]).toEqual(["2", "2", "2"]); // ...and lands last, so A follows it
  });

  it("small keys: another tab's localStorage write reloads the screen too", async () => {
    const storage: (() => void)[] = [];
    vi.stubGlobal("addEventListener", (t: string, f: () => void) => void (t === "storage" && storage.push(f)));
    await mirror(local());
    let reloads = 0;
    const off = onChanged(() => reloads++);
    storage.forEach((f) => (f(), f())); // a burst
    await settle();
    expect(reloads).toBe(1);
    off();
  });

  it("without Web Locks it still saves and tells the other tab", async () => {
    vi.stubGlobal("navigator", {});
    const [a, b] = await tabs();
    a.setItem(k, "1");
    await settle();
    expect([b.getItem(k), idb.m.get(k)]).toEqual(["1", "1"]);
  });
});
