import { expect, it } from "vitest";
import { BLOB_MAX, blobKey, fetchBlob, putBlobs } from "../../packages/sync/blobs";
import { sum, type Store } from "../../packages/sync/folder";
import { space } from "../../packages/sync/sync";

const memory = () => {
  const bytes: Record<string, Uint8Array> = {};
  const s: Store = { name: "mem", list: async () => Object.keys(bytes), read: async () => null, write: async () => {}, readBytes: async (n) => bytes[n] ?? null, writeBytes: async (n, b) => void (bytes[n] = b), remove: async () => {}, url: async (n) => n };
  return s;
};
it("sync's putBlobs sends a file over 25 MB in pieces and fetchBlob (device fetchFile) opens it on another device (ADR 0066)", async () => {
  const s = memory(), key = blobKey(space("abcd-efgh-ijkl").key);
  const big = Uint8Array.from({ length: BLOB_MAX + 5 }, (_, i) => (i * 7 + (i >> 9)) & 255), n = `f-video-${sum(big)}.mp4`;
  expect(await putBlobs(s, key, [n], async () => ({ bytes: big }))).toEqual({ stuck: [], big: [] });
  expect(await fetchBlob(s, key, n)).toEqual(big);
});
