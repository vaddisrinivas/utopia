// A large file that is removed takes its own pieces along (ADR 0147), whatever another device does at the same moment; files 2.8.7 left still open.
import { describe, expect, it } from "vitest";
import { gcm } from "@noble/ciphers/aes.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { blobKey, blobName, fetchBlob, sealBytes } from "@utopia/sync/blobs";
import { CHUNK, fetchLarge, putLarge, removeLarge } from "@utopia/sync/blobs/chunks";
import { sum, type Store } from "@utopia/sync/folder";
import { space } from "@utopia/runtime/session/sync";
import { blobs as old } from "./fixtures/v287/sync.mjs";

const memory = (hook: (op: string, n: string) => void | Promise<void> = () => undefined) => {
  const bytes: Record<string, Uint8Array> = {};
  const s: Store = { name: "mem", list: async () => Object.keys(bytes), read: async () => null, write: async () => {},
    readBytes: async (n) => bytes[n] ?? null, writeBytes: async (n, b) => { await hook("write", n); bytes[n] = b; }, remove: async (n) => { await hook("remove", n); delete bytes[n]; }, url: async (n) => n };
  return Object.assign(s, { bytes });
};
const key = blobKey(space("abcd-efgh-ijkl").key);
const bytesOf = (seed: number, len = CHUNK + 1000) => { let x = seed; return Uint8Array.from({ length: len }, () => ((x = (Math.imul(x, 1103515245) + 12345) | 0), (x >>> 16) & 255)); };
const big = bytesOf(1), n = `f-video-${sum(big)}.mp4`;
const left = () => { let v: string[] = []; return { get: () => v, set: (x: string[]) => void (v = x) }; };

describe("a removed large file", () => {
  it("leaves nothing in the store, and another file with the same pieces still opens", async () => {
    const s = memory(), b2 = big.slice(), n2 = `f-video-${sum((b2[b2.length - 1] ^= 1, b2))}.mp4`;
    await putLarge(s, key, n, big);
    await putLarge(s, key, n2, b2);
    await removeLarge(s, key, n, left());
    expect(await fetchLarge(s, key, n2)).toEqual(b2);
    await removeLarge(s, key, n2, left());
    expect(Object.keys(s.bytes)).toEqual([]);
  });
  it("cut short after the listing went: the next round removes the rest", async () => {
    let fail = 0;
    const s = memory((op) => { if (op === "remove" && ++fail === 2) throw new Error("offline"); }), l = left();
    await putLarge(s, key, n, big);
    await expect(removeLarge(s, key, n, l)).rejects.toThrow("offline");
    expect(Object.keys(s.bytes)).toHaveLength(2);
    await removeLarge(s, key, n, l);
    expect([Object.keys(s.bytes), l.get()]).toEqual([[], []]);
  });
  it("is sent again by another device at any moment of the removal: it opens, at the latest after that device's next round", async () => {
    for (let at = 1; at <= 4; at++) for (const of of ["write", "remove"]) {
      let ops = 0, busy = false, other: Promise<unknown> | undefined;
      const s = memory(async (op) => { if (!busy && op === "remove" && ++ops === at) { busy = true; other = putLarge(s, key, n, big); if (of === "write") await other; } });
      await putLarge(s, key, n, big);
      await removeLarge(s, key, n, left());
      await other;
      if (!other) continue;
      await putLarge(s, key, n, big); // its next round: a file it holds that isn't listed goes up again
      expect(await fetchLarge(s, key, n), `${at} ${of}`).toEqual(big);
    }
  });
});
describe("left by 2.8.7", () => {
  it("a large file it sent opens", async () => {
    const s = memory(), whole = bytesOf(9, 26 * 2 ** 20), w = `f-video-${sum(whole)}.mp4`;
    expect(await old.putBlobs(s, key, [w], async () => ({ bytes: whole }))).toEqual({ stuck: [], big: [] });
    expect(await fetchBlob(s, key, w)).toEqual(whole);
  });
  it("pieces named the 2.8.7 way may belong to other files: they stay", async () => {
    const s = memory(), p = `c-${sum(big)}.bin`, at = blobName(key, n), nonce = new Uint8Array(12);
    s.bytes[blobName(key, p)] = sealBytes(key, p, big);
    s.bytes[at] = new Uint8Array([...nonce, ...gcm(key, nonce, utf8ToBytes(`m:${n}`)).encrypt(utf8ToBytes(JSON.stringify({ size: big.length, chunk: big.length, parts: [p] })))]);
    expect(await fetchLarge(s, key, n)).toEqual(big);
    await removeLarge(s, key, n, left());
    expect(Object.keys(s.bytes)).toEqual([blobName(key, p)]);
  });
});
