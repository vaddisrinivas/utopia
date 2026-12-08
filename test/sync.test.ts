// Sync: three-way merge keeps both devices' edits; the relay stores only ciphertext.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { merge3, mergeSnapshots, open, seal, space, syncOnce } from "../src/utopia/sync";

describe("merge3", () => {
  const base = { meals: [{ id: 1, name: "Eggs" }, { id: 2, name: "Soup" }], goal: 2000 };
  it("keeps adds from both sides, newest first", () =>
    expect(merge3(base, { ...base, meals: [{ id: 3, name: "Tea" }, ...base.meals] }, { ...base, meals: [{ id: 4, name: "Rice" }, ...base.meals] })).toEqual({
      ...base, meals: [{ id: 4, name: "Rice" }, { id: 3, name: "Tea" }, ...base.meals],
    }));
  it("deletes on one side and edits on the other field by field", () =>
    expect(merge3(base, { meals: [{ id: 1, name: "Eggs!" }, base.meals[1]], goal: 2000 }, { meals: [base.meals[0]], goal: 1800 })).toEqual({ meals: [{ id: 1, name: "Eggs!" }], goal: 1800 }));
  it("merges inside an item and lets mine win a true clash", () =>
    expect(merge3({ a: { x: 1, y: 1 } }, { a: { x: 2, y: 1 } }, { a: { x: 3, y: 5 } })).toEqual({ a: { x: 2, y: 5 } }));
  it("drops keys deleted on one side unless the other changed them", () => {
    expect(merge3({ a: 1, b: 1 }, { a: 1 }, { a: 1, b: 1 })).toEqual({ a: 1 });
    expect(merge3({ a: 1, b: 1 }, { a: 1 }, { a: 1, b: 2 })).toEqual({ a: 1, b: 2 });
  });
});

describe("library snapshots: newer change wins, delete markers", () => {
  type S = { order?: string[]; apps?: Record<string, unknown>; data?: Record<string, { pages: { id: string; t?: string }[] }>; gone?: Record<string, number>; changed?: Record<string, number>; conflicts?: unknown[] };
  const merge = (b: S, m: S, t: S, now = 1e12) => mergeSnapshots(b, m, t, now) as S;
  const both: S = { order: ["notes", "habits"], apps: { notes: { name: "Notes" }, habits: { name: "Habits" } }, data: { notes: { pages: [{ id: "1" }, { id: "2" }] } } };
  const phone: S = { order: ["notes"], apps: { notes: { name: "Notes" } }, data: { notes: { pages: [{ id: "1" }] } } };

  it("a deletion and a removed app survive a device that lost its base", () => {
    const relay = merge(both, phone, both); // the phone deleted page 2 and removed Habits since its last sync
    expect(relay.gone).toEqual({ habits: 1e12, "notes/pages/2": 1e12 });
    const laptop = merge({}, both, relay, 1e12 + 1); // the laptop lost its last-sync memory and still has both
    expect(Object.keys(laptop.apps!)).toEqual(["notes"]);
    expect(laptop.order).toEqual(["notes"]);
    expect(laptop.data!.notes.pages).toEqual([{ id: "1" }]);
    const { gone: _, ...old } = relay; // without markers they would come back
    expect(Object.keys(merge({}, both, old).apps!).sort()).toEqual(["habits", "notes"]);
  });
  it("re-adding with a base clears the marker; an app used after its removal stays", () => {
    const relay = merge(both, phone, both);
    expect(merge(relay, { ...phone, data: { notes: { pages: [{ id: "2" }, { id: "1" }] } } }, relay).gone).toEqual({ habits: 1e12 });
    expect(Object.keys(merge({}, { ...both, changed: { habits: 2e12 } }, relay, 2e12).apps!).sort()).toEqual(["habits", "notes"]);
  });
  it("prunes markers and conflicts after 90 days", () => {
    const now = 1e12, day = 864e5, c = (at: number) => ({ app: "notes", path: "notes/x", other: 1, at });
    const out = merge(both, { ...both, gone: { a: now - 91 * day, b: now - 89 * day }, conflicts: [c(now - 91 * day), c(now - day)] }, both, now);
    expect(out.gone).toEqual({ b: now - 89 * day });
    expect(out.conflicts).toEqual([c(now - day)]);
  });
  it("an unchanged library merges to the same bytes, so it isn't pushed again", () => {
    const synced = merge(both, { ...both, changed: { notes: 1, habits: 2 } }, both);
    expect(JSON.stringify(merge(synced, { ...synced, changed: { habits: 2, notes: 1 }, gone: {}, conflicts: [] }, synced))).toBe(JSON.stringify(synced));
  });
  it("merges an old snapshot without the new fields", () => {
    const old: S = { ...phone, data: { notes: { pages: [{ id: "3" }, { id: "1", t: "old" }, { id: "2" }] } } }; // an old device: added 3, edited 1, removed Habits
    const out = merge(both, { ...both, data: { notes: { pages: [{ id: "1", t: "new" }, { id: "2" }] } }, changed: { notes: 5 } }, old);
    expect(out).toMatchObject({ apps: { notes: {} }, changed: { notes: 5 }, data: { notes: { pages: [{ id: "3" }, { id: "1", t: "new" }, { id: "2" }] } } });
    expect(out.apps).not.toHaveProperty("habits");
    expect(out.conflicts).toEqual([{ app: "notes", path: "notes/pages/1/t", other: "old", at: 1e12 }]);
  });
});

describe("encrypted sync through the relay", () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  let url = "";
  let server: { close(): void };
  beforeAll(async () => {
    process.env.RELAY_DIR = dir;
    // @ts-expect-error tsx-only script path
    const { relay } = await import("../scripts/relay.mts");
    await new Promise<void>((r) => relay.listen(0, r));
    url = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
    server = relay;
  });
  afterAll(() => server.close());

  it("round-trips ciphertext and rejects the wrong code", () => {
    const s = space("alpha-beta"), blob = seal(s.key, { hi: 1 });
    expect(open(s.key, blob)).toEqual({ hi: 1 });
    expect(() => open(space("other").key, blob)).toThrow();
  });

  it("two devices edit offline, sync, and both see everything", async () => {
    const code = "a1b2-c3d4-e5f6";
    const base = { data: { food: { meals: [{ id: 1, name: "Eggs" }] } } };
    const phone = await syncOnce(url, code, {}, base); // first device seeds the space
    const laptopStart = await syncOnce(url, code, {}, {}); // second device joins with nothing
    expect(laptopStart).toEqual(base);
    // both edit offline
    const phoneEdit = { data: { food: { meals: [{ id: 2, name: "Soup" }, { id: 1, name: "Eggs" }] } } };
    const laptopEdit = { data: { food: { meals: [{ id: 1, name: "Eggs" }] }, habits: { done: 3 } } };
    await syncOnce(url, code, phone, phoneEdit);
    const laptop = await syncOnce(url, code, laptopStart, laptopEdit);
    expect(laptop).toEqual({ data: { food: { meals: [{ id: 2, name: "Soup" }, { id: 1, name: "Eggs" }] }, habits: { done: 3 } } });
    expect(await syncOnce(url, code, phoneEdit, phoneEdit)).toEqual(laptop); // phone catches up
    // the relay holds nothing readable
    const stored = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("");
    expect(stored).not.toMatch(/Soup|Eggs|habits|food/);
    expect(stored).not.toContain(code);
  });

  it("opens an old-format blob and tags new ones", () => {
    const s = space("legacy-code"), old = seal(s.key, { n: 1 });
    expect(open(s.key, old, s.id, 3)).toEqual({ n: 1 });
    expect(seal(s.key, { n: 1 }, s.id, 3).startsWith("75743200")).toBe(true);
  });

  it("refuses a blob replayed under another revision or space", () => {
    const s = space("replay-code"), blob = seal(s.key, { n: 1 }, s.id, 2);
    expect(open(s.key, blob, s.id, 2)).toEqual({ n: 1 });
    expect(() => open(s.key, blob, s.id, 1)).toThrow();
    expect(() => open(s.key, blob, space("x").id, 2)).toThrow();
  });

  it("a clash resolves to the newer change whichever device syncs first", async () => {
    const base = { order: ["notes"], apps: { notes: { name: "Notes" } }, data: { notes: { pages: [{ id: "1", t: "Milk" }] } }, grants: {} };
    const edit = (t: string, at: number) => ({ ...base, data: { notes: { pages: [{ id: "1", t }] } }, changed: { notes: at } });
    const phone = edit("Oat milk", 100), laptop = edit("Soy milk", 200);
    const round = async (code: string, first: unknown, second: unknown) => {
      const seed = await syncOnce(url, code, {}, base);
      const a = await syncOnce(url, code, seed, first), b = await syncOnce(url, code, seed, second);
      expect(await syncOnce(url, code, a, a)).toEqual(b); // the first device catches up to the same result
      return b as typeof base & { conflicts: unknown[] };
    };
    const one = await round("clash-one", phone, laptop), two = await round("clash-two", laptop, phone);
    expect(one.data).toEqual(two.data);
    expect(one.data.notes.pages[0].t).toBe("Soy milk");
    for (const r of [one, two]) expect(r.conflicts).toEqual([{ app: "notes", path: "notes/pages/1/t", other: "Oat milk", at: expect.any(Number) }]);
  });

  it("refuses an untagged blob once a tagged one was opened for the space", async () => {
    const code = "downgrade-code", s = space(code);
    let rev = 0, v2 = false;
    const mem = { get: () => rev, set: (n: number) => void (rev = Math.max(rev, n)), tagged: () => v2, tag: () => void (v2 = true) };
    await syncOnce(url, code, {}, { a: 1 }, s, mem);
    expect(v2).toBe(true);
    writeFileSync(join(dir, `${s.id}.json`), JSON.stringify({ rev: 9, blob: seal(s.key, { a: 0 }) })); // an old-format copy, even at a higher revision
    await expect(syncOnce(url, code, { a: 1 }, { a: 1 }, s, mem)).rejects.toThrow("The relay sent an older copy");
    expect(await syncOnce(url, code, {}, {}, s)).toEqual({ a: 0 }); // a device that never saw a tagged blob still opens it
  });

  it("refuses a rolled-back revision", async () => {
    const code = "rollback-code", s = space(code);
    let seen = 0;
    const mem = { get: () => seen, set: (n: number) => void (seen = Math.max(seen, n)) };
    await syncOnce(url, code, {}, { a: 1 }, s, mem);
    await syncOnce(url, code, { a: 1 }, { a: 2 }, s, mem);
    expect(seen).toBe(2);
    const file = join(dir, `${s.id}.json`), cur = JSON.parse(readFileSync(file, "utf8"));
    const old = seal(s.key, { a: 1 }, s.id, 1);
    writeFileSync(file, JSON.stringify({ rev: 1, blob: old })); // relay rewinds to the earlier copy
    await expect(syncOnce(url, code, { a: 2 }, { a: 2 }, s, mem)).rejects.toThrow("The relay sent an older copy");
    writeFileSync(file, JSON.stringify(cur));
    expect(await syncOnce(url, code, { a: 2 }, { a: 2 }, s, mem)).toEqual({ a: 2 });
  });
});
