// @no-shell
import { describe, expect, it } from "vitest";
import { BLOB, BLOB_MAX, blobKey, blobName, fetchBlob, openBytes, putBlobs, sealBytes } from "@utopia/sync/blobs";
import { folderFiles, putFiles, readFile, sum, type Store } from "@utopia/sync/folder";
import { space } from "@utopia/runtime/session/sync";

const memory = () => {
  const bytes: Record<string, Uint8Array> = {}, writes: string[] = [];
  const s: Store = { name: "mem", list: async () => Object.keys(bytes), read: async () => null, write: async () => {}, readBytes: async (n) => bytes[n] ?? null,
    writeBytes: async (n, b) => void (writes.push(n), (bytes[n] = b)), remove: async (n) => void delete bytes[n], url: async (n) => n };
  return Object.assign(s, { bytes, writes });
};
const key = blobKey(space("abcd-efgh-ijkl").key), other = blobKey(space("zzzz-zzzz-zzzz").key);
const photo = new TextEncoder().encode("a photo of the sea"), n = `f-photos-${sum(photo)}.jpg`;
const has = (m: Record<string, Uint8Array>) => async (x: string) => (m[x] ? { bytes: m[x] } : null);

describe("media files sealed for every device of a space", () => {
  it("seals with the space key: the store sees neither the bytes, the app nor the hash; another key or name doesn't open it", () => {
    const sealed = sealBytes(key, n, photo), at = blobName(key, n);
    expect(at).toMatch(BLOB);
    expect(at).not.toContain("photos");
    expect(at).not.toContain(sum(photo));
    expect(Buffer.from(sealed).includes(Buffer.from(photo))).toBe(false);
    expect(sealBytes(key, n, photo)).not.toEqual(sealed); // a fresh nonce each time
    expect(openBytes(key, n, sealed)).toEqual(photo);
    expect(() => openBytes(other, n, sealed)).toThrow();
    expect(() => openBytes(key, `f-photos-${"0".repeat(16)}.jpg`, sealed)).toThrow(); // bound to its own name
    expect(blobName(other, n)).not.toBe(at);
  });

  it("uploads once, then another device fetches it lazily; the same file on two devices is one copy", async () => {
    const s = memory();
    expect(await putBlobs(s, key, [n], has({ [n]: photo }))).toEqual({ stuck: [], big: [] });
    expect(s.writes).toEqual([blobName(key, n)]);
    await putBlobs(s, key, [n], has({ [n]: photo })); // the second device holds the same file
    await putBlobs(s, key, [n, n], has({ [n]: photo }));
    expect(s.writes).toHaveLength(1);
    expect(await fetchBlob(s, key, n)).toEqual(photo);
    expect(await fetchBlob(s, other, n)).toBeNull(); // another space
  });

  it("a file whose sending was cut short goes up again, also after a restart, and is then left alone", async () => {
    const kept = new Map<string, string>(), was = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
    try {
      const s = memory(), write = s.writeBytes, plain = async (x: string) => (x === n ? { bytes: photo, mime: "image/jpeg" } : null);
      s.writeBytes = async (at, b, mime) => { await write(at, b.slice(0, 9), mime); throw new Error("the network went"); };
      expect([await putBlobs(s, key, [n], plain), await putFiles(s, new Set([n]), plain)]).toEqual([{ stuck: [n], big: [] }, [n]]);
      s.writeBytes = write;
      expect([await putBlobs(s, key, [n], plain), await putFiles(s, new Set([n]), plain)]).toEqual([{ stuck: [], big: [] }, []]);
      expect([await fetchBlob(s, key, n), await readFile(s, n)]).toEqual([photo, photo]);
      const sent = s.writes.length;
      await putBlobs(s, key, [n], plain);
      await putFiles(s, new Set([n]), plain);
      expect(s.writes).toHaveLength(sent);
    } finally { if (was) Object.defineProperty(globalThis, "localStorage", was); else delete (globalThis as { localStorage?: unknown }).localStorage; }
  });

  it("a file this device lacks is left to the one that has it; a failed upload is retried; too big stays home", async () => {
    const s = memory(), big = `f-photos-${"1".repeat(16)}.mov`, gone = `f-photos-${"2".repeat(16)}.jpg`;
    const huge = { bytes: { length: 2 ** 31 + 1 } as Uint8Array };
    expect(await putBlobs(s, key, [gone, big], async (x) => (x === big ? huge : null))).toEqual({ stuck: [], big: [big] });
    expect(s.writes).toEqual([]);
    s.writeBytes = async () => { throw new Error("offline"); };
    expect(await putBlobs(s, key, [n], has({ [n]: photo }))).toEqual({ stuck: [n], big: [] });
  });

  it("missing, half-uploaded or tampered reads as not there yet", async () => {
    const s = memory();
    expect(await fetchBlob(s, key, n)).toBeNull();
    s.bytes[blobName(key, n)] = sealBytes(key, n, photo).slice(0, 20);
    expect(await fetchBlob(s, key, n)).toBeNull();
    const evil = new TextEncoder().encode("not the photo");
    s.bytes[blobName(key, n)] = sealBytes(key, n, evil); // sealed right, wrong bytes for the name
    expect(await fetchBlob(s, key, n)).toBeNull();
  });

  it("sealed files aren't listed as your own files in the folder", async () => {
    const s = memory();
    await putBlobs(s, key, [n], has({ [n]: photo }));
    s.bytes["Holiday.jpg"] = photo;
    expect((await folderFiles(s)).map((f) => f.name)).toEqual(["Holiday.jpg"]);
  });
});
