// What a sync round does today where no other test goes: a relay that keeps refusing, a history with a hole in it, an old snapshot with nothing new.
import { describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { seal, space2, syncCrdt, type Io, type Pulled } from "@utopia/runtime/session/sync";

type O = Record<string, any>;
const sp = space2("branch-test-code");
const TAG4 = "75743400";
const lib = (...titles: string[]): O => ({ order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, grants: {}, data: { n: { items: titles.map((t) => ({ id: t, t })) } } });
const titles = (s: ReturnType<typeof crdt.load>) => (((crdt.snapshot(s) as O).data?.n?.items ?? []) as O[]).map((x) => x.t).sort();
const collided = "Sync kept colliding: try again";
const lost = "The relay lost part of your sync history. If it was reset on purpose, use a new sync code.";
let at = 0;

/** A space as the builds before the key upgrade left it, and its mailbox: `refuse` writes are turned away. */
const before = (refuse: number) => {
  const r = { blob: seal(sp.old!.key, crdt.wire(crdt.seed(lib("from the old phone"))), sp.old!.id, 1, true), puts: 0 };
  const io: Io = { get: async () => ({ rev: 1, blob: r.blob }), put: async (_rev, blob) => (++r.puts > refuse ? ((r.blob = blob), true) : false) };
  return { r, io };
};
/** An empty mailbox that keeps what it is given. */
const mailbox = () => {
  const r = { rev: 0, blob: undefined as string | undefined, puts: 0 };
  const io: Io = { get: async () => ({ rev: r.rev, blob: r.blob }), put: async (rev, blob) => (r.puts++, (r.rev = rev + 1), (r.blob = blob), true) };
  return { r, io };
};

describe("the old space's marker", () => {
  it("takes the old phone's content in, then closes the old space", async () => {
    const old = before(0), box = mailbox(), store = crdt.seed(lib("mine"));
    await syncCrdt(box.io, sp, store, undefined, undefined, old.io);
    expect([old.r.puts, box.r.puts, old.r.blob.startsWith(TAG4), titles(store)]).toEqual([1, 1, true, ["from the old phone", "mine"]]);
  });
  it("is written again when an old device got there first", async () => {
    const old = before(1), box = mailbox(), store = crdt.seed(lib("mine"));
    let moved = 0;
    await syncCrdt(box.io, sp, store, { get: () => 0, set: () => undefined, move: () => void moved++ }, undefined, old.io);
    expect([old.r.puts, moved, old.r.blob.startsWith(TAG4), titles(store)]).toEqual([2, 1, true, ["from the old phone", "mine"]]);
  });
  it("gives up after four refusals and says so; what was taken in stays", async () => {
    const old = before(9), box = mailbox(), store = crdt.seed(lib("mine"));
    await expect(syncCrdt(box.io, sp, store, undefined, undefined, old.io)).rejects.toThrow(collided);
    expect([old.r.puts, titles(store)]).toEqual([4, ["from the old phone", "mine"]]);
  });
});

/** A relay with a log that holds one snapshot and answers as told. */
const log = (held: ReturnType<typeof crdt.load>, over: Partial<Pulled> = {}, snapBlob?: string) => {
  const snap = { rev: 1, blob: snapBlob ?? seal(sp.key, crdt.wire(held), sp.id, 1, "v2") };
  const r = { appends: 0, puts: 0, accept: { append: false as boolean, put: 0 } };
  const io: Io = {
    at: `log${at++}`,
    get: async () => ({ rev: 1, blob: snap.blob }),
    pull: async (since) => ({ rev: 1, ...(since < 1 && { snap }), deltas: [], size: 8 << 20, n: 0, bytes: 0, ...over }),
    append: async () => (r.appends++, r.accept.append),
    put: async () => ++r.puts > r.accept.put,
  };
  return { r, io };
};

describe("a history with a hole", () => {
  it.each<[string, Partial<Pulled>]>([
    ["no snapshot for a device that has nothing", { snap: undefined }],
    ["fewer changes than the revision says", { rev: 3 }],
  ])("is refused: %s", async (_, over) => {
    const relay = log(crdt.seed(lib("theirs")), over), store = crdt.seed(lib("mine"));
    await expect(syncCrdt(relay.io, sp, store)).rejects.toThrow(lost);
    expect([relay.r.appends, relay.r.puts, titles(store)]).toEqual([0, 0, ["mine"]]);
  });
});

describe("a relay that keeps turning the write away", () => {
  const two = () => {
    const theirs = crdt.seed(lib("theirs")), mine = crdt.load(theirs.getMergeableContent());
    crdt.edit(mine, lib("theirs"), lib("theirs", "mine"));
    return { theirs, mine };
  };
  it("changes: four tries, then the error, and this device keeps its edit", async () => {
    const { theirs, mine } = two(), relay = log(theirs);
    await expect(syncCrdt(relay.io, sp, mine)).rejects.toThrow(collided);
    expect([relay.r.appends, relay.r.puts, titles(mine)]).toEqual([4, 0, ["mine", "theirs"]]);
  });
  it.each([["gets through on the third try", 2, 3, undefined], ["gives up after four", 9, 4, collided]])("a whole snapshot: %s", async (_, refused, tries, error) => {
    const { theirs, mine } = two(), relay = log(theirs, { n: 500 }); // a long log: a snapshot is due
    relay.r.accept.put = refused;
    const out = await syncCrdt(relay.io, sp, mine).then(() => undefined, (e: Error) => e.message);
    expect([out, relay.r.puts, relay.r.appends, titles(mine)]).toEqual([error, tries, 0, ["mine", "theirs"]]);
  });
});

describe("a snapshot in the old format", () => {
  it("is written again in the new one even with nothing new here", async () => {
    const theirs = crdt.seed(lib("theirs"));
    const relay = log(theirs, {}, seal(sp.old!.key, crdt.wire(theirs), sp.old!.id, 1, true)), store = crdt.load();
    await syncCrdt(relay.io, sp, store);
    expect([relay.r.puts, relay.r.appends, titles(store)]).toEqual([1, 0, ["theirs"]]);
  });
});
