// @isolate: it names the device in crdt.ts, which the files sharing its worker would see
// The first round after the update from 2.8.7 (ADR 0173), cut off at every read and write of the store; and photos 2.8.7 left there. Old side: test/fixtures/v287.
import { expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { storeIo } from "@utopia/runtime/session/drive";
import * as sync from "@utopia/runtime/session/sync";
import { blobKey, fetchBlob, putBlobs } from "@utopia/sync/blobs";
import { fileName, sum, syncFolder, type Store } from "@utopia/sync/folder";
import { sealedStore } from "@utopia/sync/sealed";
import * as v287 from "./fixtures/v287/sync.mjs";

type S = Record<string, any>;
const lib = (...rows: string[]): S => ({ order: ["notes"], apps: {}, grants: {}, data: { notes: { items: rows.map((id) => ({ id, text: id })) } } });
const rows = (s: ReturnType<typeof crdt.load>) => ((crdt.snapshot(s) as S).data?.notes?.items ?? []).map((r: { id: string }) => r.id).sort();
/** `step` runs before and after everything that touches the store. */
const memory = (files: Map<string, any>, step = () => {}): Store => ({
  name: "mem", list: async () => (step(), [...files.keys()]), read: async (n) => (step(), files.get(n) ?? null), write: async (n, t) => { step(); files.set(n, t); step(); },
  readBytes: async (n) => files.get(n) ?? null, writeBytes: async (n, b) => void files.set(n, b), remove: async (n) => { step(); files.delete(n); step(); }, url: async () => "",
});
const CODE = "cut-off-round-code", now = sync.space2(CODE), was = v287.sync.space2(CODE), key = new Uint8Array(32).fill(7);
const routes: Record<string, (s: Store, store: ReturnType<typeof crdt.load>, base: S | undefined, old?: boolean) => Promise<unknown>> = {
  "one blob": (s, store, _b, old) => (old ? v287.sync.syncCrdt(storeIo(s, "utopia-sync.json"), was, store) : sync.syncCrdt(storeIo(s, "utopia-sync.json"), now, store)),
  "sealed files": (s, store, base, old) => (old ? v287.folder.syncFolder : syncFolder)(sealedStore(s, key), store, base),
  "readable files": (s, store, base, old) => (old ? v287.folder.syncFolder : syncFolder)(s, store, base),
};
it.each(Object.entries(routes))("%s: started again after a cut at any step, nothing is lost and nothing deleted returns", async (_n, round) => {
  let cut = 0;
  for (let whole = false; !whole; cut++) {
    const files = new Map<string, string>(), before = v287.crdt.seed({});
    v287.crdt.identify("bbb", "B");
    v287.crdt.edit(before, {}, lib("old", "gone"));
    await round(memory(files), before, undefined, true);
    const base = v287.crdt.snapshot(before) as S;
    crdt.identify("bbb", "B");
    const mine = crdt.load(JSON.parse(JSON.stringify(before.getMergeableContent())));
    crdt.edit(mine, base as never, lib("old", "unsent") as never);
    const kept = JSON.stringify(mine.getMergeableContent()); // on disk before a round begins (utopia:crdt, utopia:unsent)
    let n = 0;
    whole = await round(memory(files, () => { if (n++ === cut) throw new Error("cut"); }), mine, base).then(() => true, (e: Error) => { expect(String(e.cause ?? e)).toMatch(/cut/); return false; });
    const again = crdt.load(JSON.parse(kept));
    await round(memory(files), again, base);
    crdt.identify("ccc", "C");
    const other = crdt.seed({});
    await round(memory(files), other, undefined);
    expect([cut, rows(again), rows(other)]).toEqual([cut, ["old", "unsent"], ["old", "unsent"]]);
  }
  expect(cut).toBeGreaterThan(4);
}, 60_000);
it("a photo 2.8.7 left opens and isn't sent a second time", async () => {
  const files = new Map<string, Uint8Array>(), s = memory(files), k = blobKey(now.key), bytes = Uint8Array.from({ length: 5000 }, (_, i) => i % 251), get = async () => ({ bytes }), photo = fileName("notes", sum(bytes), "jpg");
  await v287.blobs.putBlobs(s, v287.blobs.blobKey(was.key), [photo], get);
  const names = [...files.keys()];
  await putBlobs(s, k, [photo], get);
  expect([names.length, [...files.keys()]]).toEqual([1, names]);
  expect(await fetchBlob(s, k, photo)).toEqual(bytes);
});
