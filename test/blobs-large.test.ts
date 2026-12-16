import { describe, expect, it } from "vitest";
import { blobKey } from "../packages/sync/blobs";
import { CHUNK, fetchLarge, fetchRange, largeSize, putLarge } from "../packages/sync/blobs/chunks";
import { sum, type Store } from "../packages/sync/folder";
import { space } from "../packages/sync/sync";

const memory = () => {
  const bytes: Record<string, Uint8Array> = {}, writes: string[] = [], reads: string[] = [];
  const s: Store = { name: "mem", list: async () => Object.keys(bytes), read: async () => null, write: async () => {},
    readBytes: async (n) => (reads.push(n), bytes[n] ?? null), writeBytes: async (n, b) => void (writes.push(n), (bytes[n] = b)), remove: async (n) => void delete bytes[n], url: async (n) => n };
  return Object.assign(s, { bytes, writes, reads });
};
const key = blobKey(space("abcd-efgh-ijkl").key), other = blobKey(space("zzzz-zzzz-zzzz").key);
const big = ((x) => Uint8Array.from({ length: CHUNK * 2 + 1000 }, () => ((x = (Math.imul(x, 1103515245) + 12345) | 0), (x >>> 16) & 255)))(1), n = `f-video-${sum(big)}.mp4`;

describe("large files: chunked, encrypted, deduplicated, partly downloadable", () => {
  it("a file over 25 MB round-trips and the store sees only opaque names", async () => {
    const s = memory();
    expect(await putLarge(s, key, n, big)).toEqual({ big: false, sent: 3 });
    expect(Object.keys(s.bytes).every((k) => /^u-[0-9a-f]{32}\.bin$/.test(k))).toBe(true);
    expect(await largeSize(s, key, n)).toBe(big.length);
    expect(await fetchLarge(s, key, n)).toEqual(big);
  });
  it("uploading again, or from a second device, sends nothing", async () => {
    const s = memory();
    await putLarge(s, key, n, big);
    const w = s.writes.length;
    expect((await putLarge(s, key, n, big)).sent).toBe(0);
    expect(s.writes).toHaveLength(w);
  });
  it("the same piece in two files is stored once", async () => {
    const s = memory(), b2 = big.slice(), m2 = `f-video-${sum((b2[b2.length - 1] ^= 1, b2))}.mp4`;
    await putLarge(s, key, n, big);
    expect((await putLarge(s, key, m2, b2)).sent).toBe(1); // only the changed last piece
  });
  it("a range fetches only the pieces it touches", async () => {
    const s = memory();
    await putLarge(s, key, n, big);
    s.reads.length = 0;
    expect(await fetchRange(s, key, n, CHUNK + 5, 100)).toEqual(big.subarray(CHUNK + 5, CHUNK + 105));
    expect(s.reads).toHaveLength(2); // manifest + one piece
    expect(await fetchRange(s, key, n, CHUNK - 10, 20)).toEqual(big.subarray(CHUNK - 10, CHUNK + 10)); // across a boundary
  });
  it("another space, a missing piece or a tampered piece gives null, never wrong bytes", async () => {
    const s = memory();
    await putLarge(s, key, n, big);
    expect(await fetchLarge(s, other, n)).toBeNull();
    const first = Object.keys(s.bytes).find((k) => k !== Object.keys(s.bytes)[Object.keys(s.bytes).length - 1])!;
    const keep = s.bytes[first];
    s.bytes[first] = keep.map((x, i) => (i === 20 ? x ^ 1 : x));
    expect(await fetchLarge(s, key, n)).toBeNull();
    delete s.bytes[first];
    expect(await fetchLarge(s, key, n)).toBeNull();
  });
});
