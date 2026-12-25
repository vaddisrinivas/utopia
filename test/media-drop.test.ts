// A media file no data names any more leaves the storage you picked: the copy under the key in use and the one from before device keys, and what a cut-short round left (ADR 0147).
import { beforeEach, expect, it } from "vitest";
import { disk, fresh } from "./dataloss/env";
import { blobKey, blobName, fetchBlob, putBlobs, sealBytes } from "@utopia/sync/blobs";
import { CHUNK, putLarge } from "@utopia/sync/blobs/chunks";
import { sum, type Store } from "@utopia/sync/folder";
import { space } from "@utopia/runtime/session/sync";

await import("@utopia/device/device");
const { dropBlob } = await import("@utopia/device/mediaStore");
const now = blobKey(space("abcd-efgh-ijkl").key), before = blobKey(space("mnop-qrst-uvwx").key);
let bytes = new Map<string, Uint8Array>(), left = Infinity;
const home: Store = { name: "t", list: async () => [...bytes.keys()], read: async () => null, write: async () => {}, readBytes: async (n) => bytes.get(n) ?? null, writeBytes: async (n, b) => { if (!left--) throw new Error("offline"); bytes.set(n, b); },
  remove: async (n) => { if (!left--) throw new Error("offline"); bytes.delete(n); }, url: async (n) => n };
const big = Uint8Array.from({ length: CHUNK + 9 }, (_, i) => (i * 7 + (i >> 9)) & 255), n = `f-video-${sum(big)}.mp4`;
/** `b` as a large file under the ended key, two pieces. */
const putBig = (at: string, b: Uint8Array) => putLarge(home, before, at, b);
beforeEach(() => { fresh(); bytes = new Map(); left = Infinity; });

it("goes under both keys, with its pieces; another file stays", async () => {
  await putLarge(home, now, n, big);
  await putLarge(home, before, n, big);
  const small = new Uint8Array([1, 2]), other = `f-app-${sum(small)}.png`;
  bytes.set(blobName(now, other), sealBytes(now, other, small));
  await dropBlob(home, now, [now, before], n);
  expect([...bytes.keys()]).toEqual([blobName(now, other)]);
});
it("a round cut short finishes at the next one, after a restart too", async () => {
  await putLarge(home, now, n, big);
  left = 2;
  await expect(dropBlob(home, now, [], n)).rejects.toThrow("offline");
  expect(bytes.size).toBe(1);
  left = Infinity;
  await dropBlob(home, now, [], n);
  expect([bytes.size, disk.store.get("utopia:blobsLeft")]).toEqual([0, "{}"]);
});

it.each([["small", new Uint8Array([1, 2, 3])], ["large", big]])("a %s file under an ended key moves to the current one, whatever goes wrong at whichever change, and the old copy goes last (ADR 0168)", async (what, b) => {
  const at = `f-app-${sum(b)}.mp4`;
  if (what === "large") await putBig(at, b); else bytes.set(blobName(before, at), sealBytes(before, at, b));
  const seed = bytes, names = async (k: Uint8Array) => { bytes = new Map(); await putBlobs(home, k, [at], async () => ({ bytes: b })); return [...bytes.keys()].sort(); }, want = await names(now);
  for (const here of [true, false]) for (let cut = 0, whole = false; !whole; cut++) { // until a round gets through without being cut
    fresh();
    bytes = new Map(seed);
    left = cut;
    const get = async () => (here ? { bytes: b } : null), first = await putBlobs(home, now, [at], get, [now, before]);
    whole = left >= 0;
    left = Infinity;
    expect(!!(await fetchBlob(home, now, at)) || !!(await fetchBlob(home, before, at)), `${cut}`).toBe(true);
    expect(first.stuck, `${cut}`).toEqual(whole ? [] : [at]);
    if (!whole) await putBlobs(home, now, [at], get, [now, before]);
    expect(!!(await fetchBlob(home, now, at))).toBe(true);
    expect([...bytes.keys()].sort(), `${cut}`).toEqual(want); // nothing of the old copy left
  }
}, 120_000);
