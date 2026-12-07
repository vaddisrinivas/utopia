import { syncFolder, type Snapshot, type Store } from "../src/utopia/folder";

const memory = (files: Record<string, string> = {}): Store & { files: Record<string, string> } => ({
  files, name: "mem",
  list: async () => Object.keys(files),
  read: async (n) => files[n] ?? null,
  write: async (n, t) => void (files[n] = t),
  remove: async (n) => void delete files[n],
  url: async (n) => `mem:${n}`,
});
const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } }) as unknown as Snapshot["apps"][string];
const snap = (ids: string[], data: Snapshot["data"] = {}): Snapshot => ({ order: ids, apps: Object.fromEntries(ids.map((i) => [i, app(i)])), data, grants: {} });

describe("folder sync", () => {
  it("two devices meet in one folder: union of apps, data merged, files are plain JSON", async () => {
    const f = memory();
    const a = await syncFolder(f, snap(["notes"], { notes: { pages: [{ id: "1" }] } }), null);
    expect(Object.keys(f.files).sort()).toEqual(["notes.data.json", "notes.utopia.json", "utopia.json"]);
    const b = await syncFolder(f, snap(["money"], { money: { spent: [{ id: "x" }] } }), null);
    expect(Object.keys(b.apps).sort()).toEqual(["money", "notes"]);
    const a2 = await syncFolder(f, a, a);
    expect(Object.keys(a2.apps).sort()).toEqual(["money", "notes"]);
    expect(a2.data.money).toEqual({ spent: [{ id: "x" }] });
  });
  it("a removal on one device removes the files; conflict copies are ignored", async () => {
    const f = memory();
    const base = await syncFolder(f, snap(["a", "b"]), null);
    f.files["a (1).utopia.json"] = JSON.stringify(app("a"));
    const after = await syncFolder(f, snap(["a"]), base);
    expect(Object.keys(after.apps)).toEqual(["a"]);
    expect(f.files["b.utopia.json"]).toBeUndefined();
  });
  it("a half-uploaded file stops the round instead of looking like a deletion", async () => {
    const f = memory();
    const base = await syncFolder(f, snap(["a", "b"]), null);
    f.files["b.utopia.json"] = '{"name": "b", "desc';
    await expect(syncFolder(f, base, base)).rejects.toThrow();
    expect(f.files["a.utopia.json"]).toBeDefined();
  });
});
