// Moving folder media and backups to the current key (ADR 0168): whatever goes wrong at whichever write, the file or a checked copy opens, and the next run finishes.
import { beforeEach, describe, expect, it } from "vitest";
import { disk as local, fresh, restart } from "./env";

const { randomBytes } = await import("@noble/ciphers/utils.js");
const { reseal } = await import("@utopia/sync/reseal");
const { convert, leftShut, pack, sealedStore, unpack } = await import("@utopia/sync/sealed");
const { sum } = await import("@utopia/sync/folder");
type Store = import("@utopia/sync/folder").Store;

const [now, old, strange] = [randomBytes(32), randomBytes(32), randomBytes(32)], keys = [now, old];
const bytes = randomBytes(300), MEDIA = `f-app-${sum(bytes)}.png`, BACKUP = "utopia-backup-2026-12-01-080000.json", text = JSON.stringify({ utopia: "backup", v: 1 });
const files = new Map<string, Uint8Array>(), fail = { at: 0, n: 0, how: "" };
const enc = new TextEncoder(), dec = new TextDecoder();
/** One change of the store; the one at `fail.at` goes wrong: nothing written (full), a half written, all written and no answer, or emptied and nothing written (Android). */
const change = (f: () => void, half?: () => void, none?: () => void) => {
  if (++fail.n !== fail.at) return f();
  if (fail.how === "half") half?.();
  if (fail.how === "after") f();
  if (fail.how === "emptied") none?.();
  throw new Error(fail.how);
};
const write = (n: string, b: Uint8Array) => change(() => files.set(n, b), () => files.set(n, b.slice(0, b.length / 2)), () => files.set(n, new Uint8Array()));
const s: Store = {
  name: "t", url: async () => "", list: async () => [...files.keys()],
  read: async (n) => (files.has(n) ? dec.decode(files.get(n)) : null), readBytes: async (n) => files.get(n) ?? null,
  write: async (n, t) => write(n, enc.encode(t)), writeBytes: async (n, b) => write(n, b), remove: async (n) => change(() => files.delete(n)),
};
const seed = (k = old) => { fresh(); files.clear(); Object.assign(fail, { at: 0, n: 0, how: "" }); files.set(MEDIA, pack(k, MEDIA, bytes)); files.set(BACKUP, pack(k, BACKUP, enc.encode(text))); };
const o = { me: "aa", devices: ["aa", "bb"], backups: true };
const opens = (n: string, ks: Uint8Array[]) => { // the file, or a copy of it
  for (const [at, b] of files) if (at === n || at.endsWith(`-${n}`)) try { const x = unpack(ks, n, at.endsWith(".json") ? dec.decode(b) : b); if (x) return Buffer.from(x.data).toString("hex"); } catch { /* the other one */ }
  return "";
};
const all = (ks: Uint8Array[]) => [opens(MEDIA, ks), opens(BACKUP, ks)], want = [Buffer.from(bytes).toString("hex"), Buffer.from(text).toString("hex")];
const clean = () => expect([...files.keys()].sort()).toEqual([MEDIA, BACKUP].sort());
beforeEach(() => seed());

describe("moving files to the current key", () => {
  it("moves both, leaves no copy, and looks at them once", async () => {
    expect(await reseal(s, keys, o)).toEqual({ moved: 2, left: 0, bad: [] });
    expect(all([now])).toEqual(want);
    clean();
    const at = fail.n;
    expect((await reseal(s, keys, o)).moved).toBe(0);
    expect(fail.n).toBe(at);
    expect(await sealedStore(s, keys).read(BACKUP)).toBe(text);
  });

  it("keeping files readable: a picture and a backup no key opens stay as they are and are named, the others are moved", async () => {
    const lost = "f-app-0123456789abcdef.png", gone = "utopia-backup-2026-11-01-080000.json", before = [pack(strange, lost, bytes), pack(strange, gone, enc.encode(text))];
    files.set(lost, before[0]); files.set(gone, before[1]);
    expect(await convert(s, keys, true)).toBe(2);
    expect([files.get(MEDIA), dec.decode(files.get(BACKUP))]).toEqual([bytes, text]);
    expect([files.get(lost), files.get(gone)]).toEqual(before);
    expect(leftShut()).toEqual([lost, gone].sort());
  });

  it.each(["full", "half", "after", "emptied"])("%s at every change of the store: nothing is lost and the next run finishes", async (how) => {
    await reseal(s, keys, o);
    const changes = fail.n;
    expect(changes).toBe(6);
    for (let i = 1; i <= changes; i++) {
      seed();
      Object.assign(fail, { at: i, how });
      await expect(reseal(s, keys, o)).rejects.toThrow(how);
      expect(all(keys), `change ${i}`).toEqual(want);
      restart();
      await reseal(s, keys, o);
      expect(all([now]), `after change ${i}`).toEqual(want);
      clean();
    }
  });

  it("this device's own storage is full: the files are fine and the next run finishes", async () => {
    Object.assign(local, { failAt: 1, mode: "quota" });
    await reseal(s, keys, o); // what it did is not noted down; the files don't depend on that
    expect(all([now])).toEqual(want);
    restart();
    await reseal(s, keys, o);
    expect(all([now])).toEqual(want);
    clean();
  });

  it("two devices at once, one of them stopped anywhere", async () => {
    for (let i = 1; i <= 12; i++) {
      seed();
      Object.assign(fail, { at: i, how: "half" });
      await Promise.allSettled([reseal(s, keys, o), reseal({ ...s, name: "t2" }, keys, { ...o, me: "bb" })]);
      expect(all(keys), `change ${i}`).toEqual(want);
      for (const me of ["aa", "bb"]) { fresh(); await reseal(s, keys, { ...o, me }); }
      expect(all([now])).toEqual(want);
      clean();
    }
  });

  it("another removal meanwhile: a newer key starts it again", async () => {
    await reseal(s, keys, { ...o, most: 1 });
    const newer = randomBytes(32);
    await reseal(s, [newer, ...keys], o);
    expect(all([newer])).toEqual(want);
  });

  it("a copy left by a device that is gone finishes a torn file, then goes", async () => {
    files.set(`.moving-cc-${MEDIA}`, pack(now, MEDIA, bytes));
    files.set(MEDIA, files.get(MEDIA)!.slice(0, 40));
    await reseal(s, keys, o);
    expect(all([now])).toEqual(want);
    clean();
  });

  it("backups wait for a recovery key; a file no key opens, and a readable one, stay as they are", async () => {
    seed(strange);
    const was = files.get(MEDIA);
    expect(await reseal(s, keys, { ...o, backups: false })).toEqual({ moved: 0, left: 0, bad: [MEDIA] });
    expect(files.get(MEDIA)).toBe(was);
    expect(opens(BACKUP, [strange])).toBe(want[1]);
    files.set(BACKUP, enc.encode(text));
    expect((await reseal(s, keys, o)).bad).toEqual([MEDIA]);
    expect(dec.decode(files.get(BACKUP))).toBe(text);
  });

  it("a media file that isn't what its name says, or its copy, doesn't get the current key, and Settings names it", async () => {
    const planted = pack(old, MEDIA, enc.encode("not the photo"));
    files.set(MEDIA, planted);
    files.set(`.moving-cc-${MEDIA}`, pack(old, MEDIA, enc.encode("nor this")));
    expect((await reseal(s, keys, o)).bad).toEqual([MEDIA]);
    expect(files.get(MEDIA)).toBe(planted);
    expect(leftShut()).toEqual([MEDIA]);
    files.set(MEDIA, pack(old, MEDIA, bytes)); // the real one comes, and another key with it
    await reseal(s, [randomBytes(32), ...keys], o);
    expect(leftShut()).toEqual([]);
  });
});
