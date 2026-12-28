// @no-shell
// Sync: the CRDT store keeps both devices' edits; the relay stores only ciphertext.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { open, openFor, seal, space, space2, syncCrdt } from "@utopia/runtime/session/sync";

type Seen = Parameters<typeof syncCrdt>[3];
/** One round as a device with a base: its store is seeded from `base`, its edits since go in. Returns the merged snapshot. */
const round = async (url: string, code: string, base: unknown, mine: unknown, s: Parameters<typeof syncCrdt>[1] = space(code), seen?: Seen) => {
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

  it("tags what isn't content ut2, content ut4 and a share's push ut7, and says to update for a later format", () => {
    const s = space("legacy-code");
    expect(seal(s.key, { n: 1 }, s.id, 3).startsWith("75743200")).toBe(true);
    expect(seal(s.key, { crdt: 1 }, s.id, 3, true).startsWith("75743400")).toBe(true);
    expect(seal(s.key, { signed: 1 }, s.id, 3, "share").startsWith("75743700")).toBe(true);
    for (const n of [5, 8, 9]) expect(() => open(s.key, `75743${n}00${"00".repeat(40)}`, s.id, 3), `ut${n}`).toThrow(/Update this device/); // every tag no build has written yet
  });

  it("refuses a blob replayed under another revision or space", () => {
    const s = space("replay-code"), blob = seal(s.key, { n: 1 }, s.id, 2);
    expect(open(s.key, blob, s.id, 2)).toEqual({ n: 1 });
    expect(() => open(s.key, blob, s.id, 1)).toThrow();
    expect(() => open(s.key, blob, space("x").id, 2)).toThrow();
  });

  it("leaves what was written before 2.8.8 exactly as it is and says so, whatever it is sealed as", async () => {
    const code = "import-code", s = space(code), at = join(dir, `${s.id}.json`), old = { order: ["n"], data: { n: { items: [{ id: 1 }] } } }, own = { data: { n: { items: [{ id: 2 }] } } };
    for (const [what, blob] of [["no tag", seal(s.key, old)], ["a snapshot", seal(s.key, old, s.id, 4)], ["content without a version", seal(s.key, { crdt: {} }, s.id, 4, true)], ["content of 2.8.7", seal(s.key, { v: 3, crdt: {} }, s.id, 4, true)]] as const) {
      const file = JSON.stringify({ rev: 4, blob });
      writeFileSync(at, file);
      for (let i = 0; i < 2; i++) await expect(round(url, code, {}, own, s), what).rejects.toThrow(/made by an older Utopia, before 2.8.8.*leaves it as it is/);
      expect(readFileSync(at, "utf8"), what).toBe(file);
    }
  });

  it("refuses a rolled-back revision", async () => {
    const code = "rollback-code", s = space(code);
    let seen = 0;
    const mem = { get: () => seen, set: (n: number) => void (seen = Math.max(seen, n)) };
    await round(url, code, {}, { a: 1 }, s, mem);
    await round(url, code, { a: 1 }, { a: 2 }, s, mem);
    expect(seen).toBe(2);
    const file = join(dir, `${s.id}.json`), cur = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ rev: 1, blob: seal(s.key, { a: 1 }, s.id, 1, true) })); // relay rewinds to the earlier copy
    await expect(round(url, code, { a: 2 }, { a: 2 }, s, mem)).rejects.toThrow("The relay sent an older copy");
    writeFileSync(file, JSON.stringify(cur));
    expect(await round(url, code, { a: 2 }, { a: 2 }, s, mem)).toEqual({ a: 2 });
  });

  describe("key derivation (Argon2id + labelled HKDF)", () => {
    it("derives a stable id and key, per code", () => {
      const a = space2("v2-code-one"), b = space2("V2-Code-One "), c = space2("v2-code-two");
      expect(b.id).toBe(a.id); // trimmed and case-folded
      expect(c.id).not.toBe(a.id);
      expect(a.id).toMatch(/^[0-9a-f]{32}$/);
    });

    it("opens under its own key, refuses a wrong key or revision", () => {
      const s = space2("v2-seal"), blob = seal(s.key, { n: 1 }, s.id, 3, true);
      expect(blob.startsWith("75743400")).toBe(true);
      expect(openFor(s, blob, 3)).toEqual({ n: 1 });
      expect(() => openFor(space2("v2-other"), blob, 3)).toThrow();
      expect(() => openFor(s, blob, 4)).toThrow();
    });

    it("a wrong code sees nothing", async () => expect(await round(url, "some-other-code", {}, {}, space2("some-other-code"))).toEqual({}));
  });
});
