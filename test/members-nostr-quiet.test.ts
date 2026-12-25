// A round with nothing new writes nothing, whichever client id a fresh store draws; changes and refills are still written.
// Every store here ties higher than all made before it, the order in which an unchanged round used to write.
import { beforeAll, expect, it, vi } from "vitest";
import type { Members, Role } from "@utopia/runtime/session/session";
import { setNostrIo } from "@utopia/runtime/session/nostrPort";
import { joinShare, newShare, roleOf, rotate, shareText, slice, syncShare, within, type Share, type Slice } from "@utopia/runtime/session/shared";
import { nostrIo } from "@utopia/sync/nostr";
import { dTag, fakeRelays } from "./fakeNostr";

vi.mock("tinybase", async (original) => {
  const real = await original<typeof import("tinybase")>();
  // the last part of a cell's stamp is a hash of the store's id: hand ids out in that order
  const tie = (id: string) => { const s = real.createMergeableStore(id, () => 0); s.setCell("t", "r", "c", ""); return (s.getMergeableContent()[0][0] as unknown as Record<string, [Record<string, [Record<string, [string, string]>]>]>).t[0].r[0].c[1].slice(-5); };
  const ids = Array.from({ length: 3000 }, (_, i) => `id${i}`).map((id) => [tie(id), id]).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, id]) => id);
  let n = 0;
  return { ...real, createMergeableStore: (_?: string, clock?: () => number) => { if (n >= ids.length) throw new Error("out of ids"); return real.createMergeableStore(ids[n++], clock); } };
});

const APP = "todo", net = fakeRelays(3), writes: string[] = [];
type Dev = { c: Share; base: Slice; data: Record<string, unknown> };
const lib = (data: Dev["data"]) => ({ order: [APP], apps: { [APP]: { name: "Todo", utopia: { id: APP } } }, data: { [APP]: data }, signers: {} });
const publish = net.pool.publish.bind(net.pool);
net.pool.publish = ((urls: string[], e: Parameters<typeof dTag>[0]) => { writes.push(dTag(e)); return publish(urls, e); }) as typeof net.pool.publish;
beforeAll(() => setNostrIo((_r: string, s) => nostrIo(net.address, s, net.pool, 0, 300)));

const sync = async (d: Dev, members?: Members) => {
  d.base = await syncShare(d.c, d.base, { ...lib(d.data), ...(members && { members }) });
  d.data = (within(lib(d.data), APP, slice(d.base, APP)).data[APP] ?? d.data) as Dev["data"];
  const r = roleOf(d.base, d.c);
  if (r) d.c.role = r;
};
const joined = async (o: Dev, name: string, role: Exclude<Role, "owner">) => {
  const d: Dev = { c: { ...joinShare(shareText(o.c)), name }, base: {}, data: {} };
  await sync(d); await sync(o);
  await sync(o, { ...o.base.members, [d.c.me]: { role, key: o.base.asks![d.c.me].key, name } });
  await sync(d);
  return d;
};
const started = async () => {
  const o: Dev = { c: newShare("", APP), base: {}, data: { note: "v0" } };
  await sync(o);
  const ed = await joined(o, "ed", "editor");
  await sync(o); await sync(ed);
  writes.length = 0;
  return { o, ed };
};

it("rounds with nothing new write nothing; a change, and a change back, are still written", async () => {
  const { o, ed } = await started();
  await sync(o); await sync(ed); await sync(o);
  expect(writes).toEqual([]);
  for (const note of ["v1", "v0"]) {
    ed.data = { ...ed.data, note };
    await sync(ed); await sync(o);
    expect(o.data.note).toBe(note);
  }
  expect(writes.length).toBe(2);
});

it("relays that lost the data are filled again", async () => {
  const { o, ed } = await started();
  for (const r of net.relays) r.events.clear();
  await sync(ed);
  expect(writes.length).toBe(1);
  const late = await joined(o, "late", "viewer");
  expect(late.data.note).toBe("v0");
});

it("a demotion and a removal still arrive", async () => {
  const { o, ed } = await started();
  await sync(o, { ...o.base.members, [ed.c.me]: { ...o.base.members![ed.c.me], role: "viewer" } });
  await sync(ed);
  expect(ed.c.role).toBe("viewer");
  const moved = await rotate(o.c, { ...slice(lib(o.data), APP), members: o.base.members, head: o.base.head }, [ed.c.me]);
  o.c = moved.share; o.base = moved.base;
  o.data = { ...o.data, note: "private" };
  await sync(o);
  await sync(ed).catch(() => undefined);
  expect([ed.c.code === o.c.code, ed.data.note === "private"]).toEqual([false, false]);
});
