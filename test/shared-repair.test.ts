// A shared app whose online copy can't be read (ADR 0144): the owner's device writes it again from what it holds, an editor's says so and keeps its edits, and what was there is kept first.
import { beforeEach, describe, expect, it } from "vitest";
import { disk, fresh } from "./dataloss/env";
import { CATALOG_ID } from "@utopia/runtime/package";
import { setNostrIo } from "@utopia/runtime/session/nostrPort";
import { joinShare, shareText, slice, syncShare, type Slice } from "@utopia/runtime/session/shared";
import * as crdt from "@utopia/runtime/session/crdt";
import { space, space2, syncCrdt, Unreadable, type Io } from "@utopia/runtime/session/sync";
import { big } from "@utopia/util/keys";
import { parseV1 } from "./support/v1";

const { library } = await import("@utopia/device/device");
library.syncSoon = (() => undefined) as never;
type Box = { rev: number; blob?: string };
let boxes = new Map<string, Box>(), broken = new Map<string, boolean>(), puts: string[] = [];
const io = (s: { id: string }): Io => ({
  forgets: true,
  get: async () => { const stuck = broken.get(s.id); if (stuck !== undefined) throw new Unreadable("The newest sync hasn't reached every relay yet: try again in a moment", boxes.get(s.id)!.rev, stuck); return { ...(boxes.get(s.id) ?? { rev: 0 }) }; },
  put: async (rev, blob) => { if ((boxes.get(s.id)?.rev ?? 0) !== rev) return false; puts.push(s.id); broken.delete(s.id); boxes.set(s.id, { rev: rev + 1, blob }); return true; },
});
const app = parseV1({ name: "T", description: "t", utopia: { v: 1, id: "todo" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const add = (id: string) => library.save("todo", { items: [...((library.data("todo")?.items ?? []) as object[]), { id }] } as never);
const ids = (d: unknown) => ((d as { items: { id: string }[] }).items ?? []).map((x) => x.id).sort();
const kept = () => [...disk.store].filter(([k]) => k.startsWith("utopia:bad:share:todo")).map(([, v]) => v);

/** You share; Ann is let in as an editor and has added an item that everyone has. */
async function shared() {
  library.install(app); library.save("todo", { items: [{ id: "a" }] } as never);
  const mine = await library.share("todo", "nostr", "Me"), ann = joinShare(shareText(mine)), at = space(mine.code).id;
  let base: Slice = await syncShare(ann, {}, {});
  await library.syncShared("todo");
  await library.admit("todo", ann.me, "editor");
  base = await syncShare(ann, base, slice(base, "todo"));
  const sync = async (...more: string[]) => { const m = slice(base, "todo"); m.data = { todo: { items: [...(base.data!.todo as { items: object[] }).items, ...more.map((id) => ({ id }))] } }; return (base = await syncShare(ann, base, m)); };
  await sync("b"); await library.syncShared("todo");
  expect(ids(library.data("todo"))).toEqual(["a", "b"]);
  puts = [];
  return { at, sync };
}
beforeEach(() => { fresh(); boxes = new Map(); broken = new Map(); setNostrIo((_r: string, s: { id: string }) => io(s)); });

describe("the relays hold parts of a shared copy that don't fit together", () => {
  it("nothing is written until it has stayed so; then the owner's device puts it back and the editor's offline edit arrives", async () => {
    const { at, sync } = await shared();
    add("c");
    broken.set(at, false);
    await expect(library.syncShared("todo")).rejects.toThrow("hasn't reached every relay");
    expect(puts).toEqual([]);
    broken.set(at, true);
    await library.syncShared("todo");
    expect(ids((await sync("d")).data!.todo)).toEqual(["a", "b", "c", "d"]);
    await library.syncShared("todo");
    expect(ids(library.data("todo"))).toEqual(["a", "b", "c", "d"]);
  });
  it("an editor's device writes nothing, says who can put it back, and keeps its edits", async () => {
    const { at } = await shared(), was = library.shareOf("todo")!;
    library.setShare("todo", { ...was, role: "editor", me: was.me }); // the same device as an editor
    add("c");
    broken.set(at, true);
    await expect(library.syncShared("todo")).rejects.toThrow("Its owner's device puts it back");
    expect(puts).toEqual([]);
    expect(ids(library.data("todo"))).toEqual(["a", "b", "c"]);
  });
});
describe("a shared copy that doesn't open", () => {
  it("is kept on this device before the next write replaces it", async () => {
    const { at } = await shared();
    boxes.set(at, { rev: boxes.get(at)!.rev, blob: "ab".repeat(60) });
    await library.syncShared("todo");
    expect(kept()).toEqual(["ab".repeat(60)]);
    expect(big("utopia:bad:share:todo")).toBe(true); // on the web it lives in IndexedDB: it can be as large as the app's data
    expect(ids(library.data("todo"))).toEqual(["a", "b"]);
  });
  it("sent again and again by a member: the first and the newest two are kept, and nothing of the person's goes", async () => {
    const { at } = await shared(), blob = (n: number) => `${n}`.padStart(4, "0").repeat(300);
    disk.store.set("utopia:bad:utopia:data:todo", "{mine"); disk.store.set("utopia:bad:share:todo-2", "another share's");
    for (let n = 1; n <= 30; n++) { boxes.set(at, { rev: boxes.get(at)!.rev + 1, blob: blob(n) }); await library.syncShared("todo"); }
    expect([...disk.store].filter(([k]) => /^utopia:bad:share:todo(#|$)/.test(k)).map(([, v]) => v).sort()).toEqual([blob(1), blob(29), blob(30)]);
    expect([disk.store.get("utopia:bad:utopia:data:todo"), disk.store.get("utopia:bad:share:todo-2")]).toEqual(["{mine", "another share's"]);
    expect(ids(library.data("todo"))).toEqual(["a", "b"]);
  });
  it("sent when the disk has no room for a fourth: an older one goes, the first and the newest stay, and the round ends", async () => {
    const { at } = await shared(), blob = (n: number) => `${n}`.padStart(4, "0").repeat(300), set = globalThis.localStorage.setItem;
    const room = () => kept().length < 3;
    globalThis.localStorage.setItem = (k: string, v: string) => { if (k.startsWith("utopia:bad:") && !room()) throw new Error("quota"); set.call(globalThis.localStorage, k, v); };
    try { for (let n = 1; n <= 6; n++) { boxes.set(at, { rev: boxes.get(at)!.rev + 1, blob: blob(n) }); await library.syncShared("todo"); } } finally { globalThis.localStorage.setItem = set; }
    expect(kept().sort()).toEqual([blob(1), blob(5), blob(6)]);
  });
  it("with no room to keep it, nothing is written over it", async () => {
    const { at } = await shared(), set = globalThis.localStorage.setItem;
    boxes.set(at, { rev: boxes.get(at)!.rev, blob: "ab".repeat(60) });
    globalThis.localStorage.setItem = (k: string, v: string) => { if (!k.startsWith("utopia:bad:")) set.call(globalThis.localStorage, k, v); };
    try { await expect(library.syncShared("todo")).rejects.toThrow("no room"); } finally { globalThis.localStorage.setItem = set; }
    expect(boxes.get(at)!.blob).toBe("ab".repeat(60));
  });
});
it("the space from before the key upgrade can't be put together: the space in use still syncs, and the old one is asked for again", async () => {
  const s = space2("abcd-efgh-ijkl"), old: Io = io(s.old!), store = crdt.seed({ data: { n: { t: "x" } } });
  let asked = 0;
  boxes.set(s.old!.id, { rev: 3, blob: "00" });
  for (const stuck of [false, true, true]) {
    broken.set(s.old!.id, stuck);
    const round = syncCrdt(io(s), s, store, undefined, undefined, { ...old, get: () => (asked++, old.get()) });
    if (stuck) await round; else await expect(round).rejects.toThrow("hasn't reached every relay");
  }
  expect([boxes.get(s.id)?.rev, asked]).toEqual([1, 3]);
});
