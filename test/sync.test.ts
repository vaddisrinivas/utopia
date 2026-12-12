// Sync: the CRDT store keeps both devices' edits; the relay stores only ciphertext.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as crdt from "../src/utopia/crdt";
import { open, seal, space, syncCrdt } from "../src/utopia/sync";

type Seen = Parameters<typeof syncCrdt>[3];
/** One round as a device with a base: its store is seeded from `base`, its edits since go in. Returns the merged snapshot. */
const round = async (url: string, code: string, base: unknown, mine: unknown, s = space(code), seen?: Seen) => {
  const store = crdt.seed(base);
  crdt.edit(store, base, mine);
  await syncCrdt(url, s, store, seen);
  return crdt.snapshot(store);
};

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
    const phone = await round(url, code, {}, base); // first device seeds the space
    const laptopStart = await round(url, code, {}, {}); // second device joins with nothing
    expect(laptopStart).toEqual(base);
    const phoneEdit = { data: { food: { meals: [{ id: 2, name: "Soup" }, { id: 1, name: "Eggs" }] } } };
    const laptopEdit = { data: { food: { meals: [{ id: 1, name: "Eggs" }] }, habits: { done: 3 } } };
    await round(url, code, phone, phoneEdit);
    const laptop = await round(url, code, laptopStart, laptopEdit);
    expect(laptop).toEqual({ data: { food: { meals: [{ id: 2, name: "Soup" }, { id: 1, name: "Eggs" }] }, habits: { done: 3 } } });
    expect(await round(url, code, phoneEdit, phoneEdit)).toEqual(laptop); // phone catches up
    const stored = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("");
    expect(stored).not.toMatch(/Soup|Eggs|habits|food/); // the relay holds nothing readable
    expect(stored).not.toContain(code);
  });

  it("opens an old-format blob, tags snapshots ut2 and CRDT content ut3, and says to update for a later format", () => {
    const s = space("legacy-code"), old = seal(s.key, { n: 1 });
    expect(open(s.key, old, s.id, 3)).toEqual({ n: 1 });
    expect(seal(s.key, { n: 1 }, s.id, 3).startsWith("75743200")).toBe(true);
    expect(seal(s.key, { crdt: 1 }, s.id, 3, true).startsWith("75743300")).toBe(true);
    expect(() => open(s.key, `75743400${"00".repeat(40)}`, s.id, 3)).toThrow(/Update this device/);
  });

  it("refuses a blob replayed under another revision or space", () => {
    const s = space("replay-code"), blob = seal(s.key, { n: 1 }, s.id, 2);
    expect(open(s.key, blob, s.id, 2)).toEqual({ n: 1 });
    expect(() => open(s.key, blob, s.id, 1)).toThrow();
    expect(() => open(s.key, blob, space("x").id, 2)).toThrow();
  });

  it("reads an old snapshot blob once (filled in), then writes CRDT content", async () => {
    const code = "import-code", s = space(code), old = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { items: [{ id: 1 }] } } };
    writeFileSync(join(dir, `${s.id}.json`), JSON.stringify({ rev: 4, blob: seal(s.key, old, s.id, 4) }));
    const got = await round(url, code, {}, { order: ["n"], data: { n: { items: [{ id: 2 }] } } }, s);
    expect(got).toMatchObject({ apps: old.apps });
    expect((got as { data: { n: { items: { id: number }[] } } }).data.n.items.map((i) => i.id).sort()).toEqual([1, 2]);
    const file = JSON.parse(readFileSync(join(dir, `${s.id}.json`), "utf8"));
    expect(file.rev).toBe(5);
    expect(file.blob.startsWith("75743300")).toBe(true);
  });

  it("refuses an untagged blob once a tagged one was opened for the space", async () => {
    const code = "downgrade-code", s = space(code);
    let rev = 0, v2 = false;
    const mem = { get: () => rev, set: (n: number) => void (rev = Math.max(rev, n)), tagged: () => v2, tag: () => void (v2 = true) };
    await round(url, code, {}, { a: 1 }, s, mem);
    expect(v2).toBe(true);
    writeFileSync(join(dir, `${s.id}.json`), JSON.stringify({ rev: 9, blob: seal(s.key, { a: 0 }) })); // an old-format copy, even at a higher revision
    await expect(round(url, code, { a: 1 }, { a: 1 }, s, mem)).rejects.toThrow("The relay sent an older copy");
    expect(await round(url, code, {}, {}, s)).toEqual({ a: 0 }); // a device that never saw a tagged blob still opens it
  });

  it("refuses a rolled-back revision", async () => {
    const code = "rollback-code", s = space(code);
    let seen = 0;
    const mem = { get: () => seen, set: (n: number) => void (seen = Math.max(seen, n)) };
    await round(url, code, {}, { a: 1 }, s, mem);
    await round(url, code, { a: 1 }, { a: 2 }, s, mem);
    expect(seen).toBe(2);
    const file = join(dir, `${s.id}.json`), cur = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ rev: 1, blob: seal(s.key, { a: 1 }, s.id, 1) })); // relay rewinds to the earlier copy
    await expect(round(url, code, { a: 2 }, { a: 2 }, s, mem)).rejects.toThrow("The relay sent an older copy");
    writeFileSync(file, JSON.stringify(cur));
    expect(await round(url, code, { a: 2 }, { a: 2 }, s, mem)).toEqual({ a: 2 });
  });
});
