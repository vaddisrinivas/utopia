// ADR 0116 over the default relay: the member list and the owner's private word to each member travel over Nostr (in-memory relays, the real transport).
// @no-shell
import { beforeAll, expect, it, vi } from "vitest";
import type { Members, Role } from "@utopia/runtime/session/session";
import { setNostrIo } from "@utopia/runtime/session/nostrPort";
import { joinShare, newShare, roleOf, rotate, shareText, slice, syncShare, within, type Share, type Slice } from "@utopia/runtime/session/shared";
import { nostrIo } from "@utopia/sync/nostr";
import { dTag, fakeRelays } from "./fakeNostr";
import { alive } from "./setup/caseStop";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again

const APP = "todo", net = fakeRelays(3), writes: string[] = [];
type Dev = { c: Share; base: Slice; data: Record<string, unknown> };
const lib = (data: Dev["data"]) => ({ order: [APP], apps: { [APP]: { name: "Todo", utopia: { id: APP } } }, data: { [APP]: data }, signers: {} });
const publish = net.pool.publish.bind(net.pool);
net.pool.publish = ((urls: string[], e: Parameters<typeof dTag>[0]) => { writes.push(dTag(e)); return publish(urls, e); }) as typeof net.pool.publish;
beforeAll(() => setNostrIo((_r: string, s) => nostrIo(net.address, s, net.pool, 0, 300)));

const sync = async (d: Dev, members?: Members) => {
  alive();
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
  expect(roleOf(d.base, d.c)).toBe(role);
  return d;
};

it("a demotion, then a removal, reach a member who was offline; the removed person learns no new code; rounds settle", async () => {
  const o: Dev = { c: newShare("", APP), base: {}, data: { note: "v0" } };
  expect(o.c.relay).toBe("nostr");
  await sync(o);
  const ed = await joined(o, "ed", "editor"), off = await joined(o, "off", "editor");

  await sync(o, { ...o.base.members, [ed.c.me]: { ...o.base.members![ed.c.me], role: "viewer" } }); // off is away
  ed.data = { ...ed.data, note: "after-demotion" };
  await sync(ed);
  await sync(off); await sync(o);
  expect([ed.c.role, off.base.members![ed.c.me].role, off.data.note, o.data.note]).toEqual(["viewer", "viewer", "v0", "v0"]);

  const before = o.c.code;
  const moved = await rotate(o.c, { ...slice(lib(o.data), APP), members: o.base.members, head: o.base.head }, [ed.c.me]); // off is away again
  o.c = moved.share; o.base = moved.base;
  o.data = { ...o.data, note: "private" };
  await sync(o);
  await sync(off);
  await sync(ed).catch(() => undefined);
  expect(o.c.code).not.toBe(before);
  expect([off.c.code, off.data.note]).toEqual([o.c.code, "private"]);
  expect([ed.c.code === o.c.code, ed.data.note === "private"]).toEqual([false, false]);

  await sync(o); await sync(off);
  writes.length = 0;
  await sync(o); await sync(off); await sync(o);
  expect(writes).toEqual([]);
});

it("one change of role costs the app's space one write", async () => {
  const o: Dev = { c: newShare("", APP), base: {}, data: { note: "v0" } };
  await sync(o);
  const ed = await joined(o, "ed", "editor");
  await sync(o); await sync(o);
  writes.length = 0;
  await sync(o, { ...o.base.members, [ed.c.me]: { ...o.base.members![ed.c.me], role: "viewer" } });
  await sync(o);
  expect(writes.length).toBe(2); // the space, and the word to ed
});
