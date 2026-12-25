// Erased means erased (ADR 0172): another tab of the site still holds everything in memory. It must not write any of it back, however late, also after the person started over.
import { expect, it, vi } from "vitest";
import "./env";

const db = vi.hoisted(() => new Map<string, string>());
vi.mock("idb-keyval", () => ({
  createStore: () => () => undefined, entries: async () => [...db], get: async (k: string) => db.get(k),
  set: async (k: string, v: string) => void db.set(k, v), del: async (k: string) => void db.delete(k), setMany: async (kv: [string, string][]) => kv.forEach(([k, v]) => db.set(k, v)), clear: async () => db.clear(),
}));
const m = new Map<string, string>();
const real = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } } as unknown as Storage;
const settle = () => new Promise((r) => setTimeout(r, 20));
const tab = async () => (vi.resetModules(), (await import("@utopia/sync/storage")).mirror(real));
const DIARY = "utopia:data:diary", PINNED = "utopia:pinned";

it("a tab that was open during an erase writes nothing back, big or small; a tab opened afterwards saves as usual", async () => {
  const a = await tab();
  a.setItem(DIARY, "private"); a.setItem(PINNED, '["diary"]'); await settle();
  const b = await tab();
  expect(b.getItem(DIARY)).toBe("private");
  a.setItem("utopia:wiped", "7"); a.removeItem(DIARY); a.removeItem(PINNED); await settle(); // what an erase does (packages/native/erase.ts)
  b.setItem(DIARY, "private"); b.setItem(PINNED, '["diary"]'); await settle();
  expect([db.get(DIARY), m.get(PINNED)]).toEqual([undefined, undefined]);
  const c = await tab();
  c.setItem(DIARY, "new"); c.setItem(PINNED, "[]"); await settle();
  expect([db.get(DIARY), m.get(PINNED)]).toEqual(["new", "[]"]);
});

it("nor a key: a sign-in refreshed in the old tab after the erase is not stored", async () => {
  db.clear(); m.clear();
  vi.doUnmock("@utopia/net/secrets"); // env.ts replaces it, and in a browser build that is this very file: here the real one stores
  vi.stubGlobal("indexedDB", {}); // without it keys are kept in memory alone, and nothing could come back
  const open = async () => { vi.resetModules(); const s = await import("@utopia/net/secrets.web"); vi.stubGlobal("localStorage", await (await import("@utopia/sync/storage")).mirror(real)); await s.openSecrets(); return s; };
  const stored = async (s: Awaited<ReturnType<typeof open>>) => (await s.secretStays("google"), db.has("v:google")); // once its writes have landed
  const signIn = (token: string) => JSON.stringify({ me: token }); // one entry an account: anything else isn't kept under this name
  const a = await open(), b = await open();
  a.setSecret("google", signIn("first"));
  expect(await stored(a), "control: a key is stored under this name").toBe(true);
  a.setSecret("google", "");
  expect(await stored(a)).toBe(false);
  m.set("utopia:wiped", "10"); // the mark, as the other tab's erase leaves it
  b.setSecret("google", signIn("refreshed"));
  expect(await stored(b)).toBe(false);
  const c = await open();
  c.setSecret("google", signIn("new"));
  expect(await stored(c), "a tab opened after the erase stores it").toBe(true);
  vi.unstubAllGlobals();
});

it("site data cleared under an open tab stops no saving, with an erase in its past or none; a tab opened after the reload is not reloaded again", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  for (const mark of [null, "7"]) {
    db.clear(); m.clear();
    if (mark) m.set("utopia:wiped", mark);
    const a = await tab();
    m.clear();
    a.setItem(DIARY, "typed"); a.setItem(PINNED, "[]"); await settle();
    expect([db.get(DIARY), m.get(PINNED), reload.mock.calls.length]).toEqual(["typed", "[]", 0]);
  }
  const before = await tab();
  m.set("utopia:wiped", "8"); // an erase elsewhere
  before.setItem(PINNED, "old");
  expect(reload).toHaveBeenCalled();
  reload.mockClear();
  (await tab()).setItem(PINNED, "new"); // what the reload opens
  expect([m.get(PINNED), reload.mock.calls.length]).toEqual(["new", 0]);
  vi.unstubAllGlobals();
});
