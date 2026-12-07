// Sync: three-way merge keeps both devices' edits; the relay stores only ciphertext.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { merge3, open, seal, space, syncOnce } from "../src/utopia/sync";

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
});
