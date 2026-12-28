// @no-shell
// What two people do to one share at the same moment (ADR 0167): nobody who was removed may hold the code it ends up on, and no edit goes missing without a word.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Members } from "@utopia/runtime/session/session";
import { close, handOver, joinShare, newShare, rotate, shareText, slice, syncApp, syncShare, unsent, type Share, type Slice } from "@utopia/runtime/session/shared";
import { space } from "@utopia/runtime/session/sync";

type Row = { id: string; t: string };
const lib = (id: string, items: Row[]) => ({ order: [id], apps: { [id]: { name: id, utopia: { id } } }, data: { [id]: { items } }, signers: {} }) as unknown as Slice;
const rows = (s: Slice, id = "g") => (s.data?.[id] as { items: Row[] } | undefined)?.items ?? [];
const texts = (s: Slice, id = "g") => rows(s, id).map((i) => i.t).sort();
const put = (s: Slice, items: Row[], id = "g") => ({ ...slice(s, id), data: { [id]: { items } } }) as unknown as Slice;
let relay = "", server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-race-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());

const go = (c: Share, b: Slice, mine = slice(b, "g"), apps?: string[]) => syncShare(c, b, mine, undefined, undefined, false, { apps });
type Dev = { c: Share; b: Slice };
/** An owner and three editors, each in step. */
async function all() {
  const owner = newShare(relay, "g"), them = [0, 1, 2].map(() => joinShare(shareText(owner)));
  let base = await syncShare(owner, {}, lib("g", [{ id: "1", t: "Milk" }]));
  for (const x of them) await syncShare(x, {}, {});
  base = await go(owner, base);
  const members: Members = { ...base.members, ...Object.fromEntries(Object.entries(base.asks!).map(([k, a]) => [k, { role: "editor" as const, key: a.key }])) };
  base = await syncShare(owner, base, { ...slice(base, "g"), members });
  const [ann, bob, cara] = await Promise.all(them.map(async (c) => ({ c, b: await syncShare(c, {}, {}) }) as Dev));
  return { owner, base, ann, bob, cara };
}
const move = async (d: Dev, without: string[] = [], apps: string[] = []) => { const r = await rotate(d.c, { ...slice(d.b, "g"), members: d.b.members, head: d.b.head }, without, d.b, apps); d.c = r.share; d.b = r.base; };
const step = async (d: Dev, apps?: string[]) => { d.b = await go(d.c, d.b, slice(d.b, "g"), apps); };
/** Runs `then` right before the first request that `match`es. */
async function between(match: (u: string, m: string) => boolean, then: () => Promise<unknown>, f: () => Promise<unknown>) {
  const real = globalThis.fetch;
  let hit = false;
  globalThis.fetch = (async (u: string, i?: RequestInit) => { if (!hit && match(String(u), i?.method ?? "GET")) { hit = true; const mine = globalThis.fetch; globalThis.fetch = real; await then(); globalThis.fetch = mine; } return real(u, i); }) as typeof fetch;
  try { await f(); } finally { globalThis.fetch = real; }
  expect(hit).toBe(true);
}
/** Every order in which the devices may come: at once, one after the other, and each cut in between by the other. */
const ORDERS = ["at once", "first, then second", "second, then first", "second inside first", "first inside second"] as const;
async function inOrder(how: (typeof ORDERS)[number], code: string, a: () => Promise<void>, b: () => Promise<void>) {
  const old = space(code).id, close = (u: string, m: string) => m === "PUT" && u.includes(old); // the moment before the old space is closed
  if (how === "at once") await Promise.all([a(), b()]);
  else if (how === "first, then second") { await a(); await b(); }
  else if (how === "second, then first") { await b(); await a(); }
  else if (how === "second inside first") await between(close, b, a);
  else await between(close, a, b);
}
/** What someone who was removed gets to read, with every way in they have. */
const reads = async (d: Dev) => { try { d.b = await go(d.c, d.b); return texts(d.b); } catch (e) { return [String(e)]; } };

describe.each(ORDERS)("two of the owner's devices, %s", (how) => {
  it("each removes another person: neither can read what is written afterwards, and it ends on one code", async () => {
    const { owner, base, ann, bob, cara } = await all(), one: Dev = { c: { ...owner }, b: base }, two: Dev = { c: { ...owner }, b: base };
    await inOrder(how, owner.code, () => move(one, [bob.c.me]), () => move(two, [ann.c.me]));
    await reads(ann); await reads(bob); // they come by while it is still moving
    for (let i = 0; i < 2; i++) { await step(one); await step(two); }
    expect(one.c.code).toBe(two.c.code);
    one.b = await go(one.c, one.b, put(one.b, [...rows(one.b), { id: "9", t: "SECRET" }]));
    for (let i = 0; i < 2; i++) for (const x of [ann, bob]) expect(await reads(x)).not.toContain("SECRET");
    for (const x of [ann, bob]) expect(x.c.code).not.toBe(one.c.code);
    await step(cara); await step(two);
    expect([texts(cara.b), texts(two.b)]).toEqual([["Milk", "SECRET"], ["Milk", "SECRET"]]);
    expect(Object.keys(two.b.members!).sort()).toEqual([owner.me, cara.c.me].sort());
  });
  it("one removes Bob, the other only moves", async () => {
    const { owner, base, ann, bob } = await all(), one: Dev = { c: { ...owner }, b: base }, two: Dev = { c: { ...owner }, b: base };
    await inOrder(how, owner.code, () => move(one, [bob.c.me]), () => move(two));
    await reads(bob);
    for (let i = 0; i < 2; i++) { await step(one); await step(two); }
    expect(one.c.code).toBe(two.c.code);
    two.b = await go(two.c, two.b, put(two.b, [...rows(two.b), { id: "9", t: "SECRET" }]));
    expect(await reads(bob)).not.toContain("SECRET");
    expect(bob.c.code).not.toBe(two.c.code);
    await step(ann);
    expect(texts(ann.b)).toEqual(["Milk", "SECRET"]);
  });
});
describe("more of the same", () => {
  it("three devices each remove one person at once", async () => {
    const { owner, base, ann, bob, cara } = await all(), devs = [0, 1, 2].map((): Dev => ({ c: { ...owner }, b: base })), them = [ann, bob, cara];
    await Promise.all(devs.map((d, i) => move(d, [them[i].c.me])));
    for (const x of them) await reads(x);
    for (let i = 0; i < 3; i++) for (const d of devs) await step(d);
    expect(new Set(devs.map((d) => d.c.code)).size).toBe(1);
    devs[0].b = await go(devs[0].c, devs[0].b, put(devs[0].b, [{ id: "9", t: "SECRET" }]));
    for (const x of them) { expect(await reads(x)).not.toContain("SECRET"); expect(x.c.code).not.toBe(devs[0].c.code); }
    expect(Object.keys(devs[0].b.members!)).toEqual([owner.me]);
  });
  it("someone removed who is let in again reads on; the next removal shuts them out again", async () => {
    const { owner, base, bob, ann } = await all(), one: Dev = { c: { ...owner }, b: base };
    const key = base.members![bob.c.me];
    await move(one, [bob.c.me]);
    expect((await reads(bob))[0]).toMatch(/removed/);
    one.b = await syncShare(one.c, one.b, { ...slice(one.b, "g"), members: { ...one.b.members, [bob.c.me]: key } });
    expect(await reads(bob)).toEqual(["Milk"]);
    expect(bob.c.code).toBe(one.c.code);
    await move(one, [bob.c.me]);
    one.b = await go(one.c, one.b, put(one.b, [{ id: "9", t: "SECRET" }]));
    expect(await reads(bob)).not.toContain("SECRET");
    await step(ann);
    expect(texts(ann.b)).toEqual(["SECRET"]);
  });
  it("someone let in while another device moves is in it afterwards", async () => {
    const { owner, base, bob } = await all(), dan = joinShare(shareText(owner)), one: Dev = { c: { ...owner }, b: base }, two: Dev = { c: { ...owner }, b: base };
    await syncShare(dan, {}, {});
    two.b = await go(two.c, two.b);
    const asked = two.b.asks![dan.me];
    await between((u, m) => m === "PUT" && u.includes(space(owner.code).id), async () => { two.b = await syncShare(two.c, two.b, { ...slice(two.b, "g"), members: { ...two.b.members, [dan.me]: { role: "viewer", key: asked.key } } }); }, () => move(one, [bob.c.me]));
    await step(two);
    expect(two.c.code).toBe(one.c.code);
    expect(texts(await syncShare(dan, {}, {}))).toEqual(["Milk"]);
    expect(dan.code).toBe(one.c.code);
  });
});

describe("a relay that lets both devices believe they were first (the public Nostr ones can)", () => {
  it.each([["the other removed Ann", true], ["the other only moved", false]])("the one whose close was lost goes where the share went, with what was written meanwhile: %s", async (_what, removes) => {
    const { owner, base, ann, bob, cara } = await all(), one: Dev = { c: { ...owner }, b: base }, two: Dev = { c: { ...owner }, b: base }, old = space(owner.code).id, real = globalThis.fetch;
    const before = await (await real(`${relay}/s/${old}`)).text();
    await move(one, removes ? [bob.c.me] : [], ["n"]);
    let hidden = 0;
    globalThis.fetch = (async (u: string, i?: RequestInit) => { // the second device never sees that close, and its own goes nowhere
      if (!String(u).includes(old)) return real(u, i);
      hidden++;
      return i?.method === "PUT" ? new Response(JSON.stringify({ rev: 99 })) : new Response(before);
    }) as typeof fetch;
    try { await move(two, [ann.c.me], ["n"]); } finally { globalThis.fetch = real; }
    expect(hidden).toBeGreaterThan(1);
    expect(two.c.code).not.toBe(one.c.code); // two codes, for now
    two.b = await go(two.c, { ...two.b }, slice(two.b, "g"), ["n"]).then((b) => b);
    expect(two.c.code).not.toBe(one.c.code); // it found out, and moved on once more: Ann was handed the other's code
    two.b = await go(two.c, two.b, put(two.b, [...rows(two.b), { id: "9", t: "SECRET" }]), ["n"]);
    for (let i = 0; i < 2; i++) { await step(one, ["n"]); await step(two, ["n"]); }
    expect(one.c.code).toBe(two.c.code);
    expect(await reads(ann)).not.toContain("SECRET");
    if (removes) expect(await reads(bob)).not.toContain("SECRET");
    await step(cara);
    expect([texts(cara.b), texts(one.b)]).toEqual([["Milk", "SECRET"], ["Milk", "SECRET"]]);
  });
  it("what the lost side wrote before it found out is not lost", async () => {
    const { owner, base, cara, ann } = await all(), one: Dev = { c: { ...owner }, b: base }, two: Dev = { c: { ...owner }, b: base }, old = space(owner.code).id, real = globalThis.fetch;
    const before = await (await real(`${relay}/s/${old}`)).text();
    await move(one);
    globalThis.fetch = (async (u: string, i?: RequestInit) => (!String(u).includes(old) ? real(u, i) : i?.method === "PUT" ? new Response(JSON.stringify({ rev: 99 })) : new Response(before))) as typeof fetch;
    try { await move(two, [ann.c.me]); await step(cara); cara.b = await go(cara.c, cara.b, put(cara.b, [{ id: "1", t: "Oat milk" }, { id: "2", t: "Eggs" }])); } finally { globalThis.fetch = real; }
    expect(cara.c.code).toBe(two.c.code);
    for (let i = 0; i < 2; i++) { await step(two); await step(one); await step(cara); }
    expect(new Set([one, two, cara].map((d) => d.c.code)).size).toBe(1);
    expect([one, two, cara].map((d) => texts(d.b))).toEqual(Array(3).fill(["Eggs", "Oat milk"]));
  });
});

describe("an edit that arrives while the share moves", () => {
  it.each([["an edit", [{ id: "1", t: "Oat milk" }]], ["a new row", [{ id: "1", t: "Milk" }, { id: "2", t: "Eggs" }]], ["a deletion", []]] as [string, Row[]][])("%s sent between the reading and the close comes along", async (_what, change) => {
    const { owner, base, ann } = await all(), one: Dev = { c: { ...owner }, b: base }, old = space(owner.code).id;
    await between((u, m) => m === "PUT" && !u.includes(old), async () => { ann.b = await go(ann.c, ann.b, put(ann.b, change)); }, () => move(one));
    await step(ann); await step(one); await step(ann);
    expect([texts(ann.b), texts(one.b)]).toEqual([change.map((x) => x.t).sort(), change.map((x) => x.t).sort()]);
  });
  it("the same in an app of a workspace, until its own old space is closed", async () => {
    const { owner, base, ann } = await all(), one: Dev = { c: { ...owner }, b: base }, old = space(owner.code).id;
    const o = await syncApp(one.c, one.b, "n", {}, lib("n", [{ id: "1", t: "Milk" }]));
    let a = await syncApp(ann.c, ann.b, "n", {}, {});
    await between((u, m) => m === "PUT" && u.includes(old), async () => { a = await syncApp(ann.c, ann.b, "n", a, put(a, [...rows(a, "n"), { id: "2", t: "ANN" }], "n")); }, () => move(one, [], ["n"]));
    const no = await syncApp(one.c, one.b, "n", o, slice(o, "n"));
    await step(ann); a = await syncApp(ann.c, ann.b, "n", a, slice(a, "n"));
    expect([texts(no, "n"), texts(a, "n")]).toEqual([["ANN", "Milk"], ["ANN", "Milk"]]);
  });
  it("the same when the workspace is handed over: what came into the app's old space after the reading comes along", async () => {
    const { owner, base, ann, bob } = await all(), old = space(owner.code).id;
    await syncApp(owner, base, "n", {}, lib("n", [{ id: "1", t: "Milk" }]));
    let a = await syncApp(ann.c, ann.b, "n", {}, {}), b = await syncApp(bob.c, bob.b, "n", {}, {});
    await between((u, m) => m === "PUT" && u.includes(old), async () => { a = await syncApp(ann.c, ann.b, "n", a, put(a, [{ id: "1", t: "ANN" }], "n")); }, () => handOver(owner, { ...slice(base, "g"), members: base.members, head: base.head }, bob.c.me, base, ["n"]));
    await step(bob); b = await syncApp(bob.c, bob.b, "n", b, slice(b, "n"));
    expect(texts(b, "n")).toEqual(["ANN"]);
  });
  it("in an app of a workspace, an old text written back over an edit nobody there had seen is asked about", async () => {
    const { owner, base, ann, bob } = await all(), wait = () => new Promise((ok) => setTimeout(ok, 5));
    await syncApp(owner, base, "n", {}, lib("n", [{ id: "1", t: "Milk" }]));
    const a = await syncApp(ann.c, ann.b, "n", {}, {}), b = await syncApp(bob.c, bob.b, "n", {}, {});
    await wait(); const typed = Date.now(); await wait();
    const b2 = await syncApp(bob.c, bob.b, "n", b, put(b, [{ id: "1", t: "Tea" }], "n")); await wait();
    await syncApp(bob.c, bob.b, "n", b2, put(b2, [{ id: "1", t: "Milk" }], "n"));
    const now = await syncApp(ann.c, ann.b, "n", a, { ...put(a, [{ id: "1", t: "Oat" }], "n"), typed: () => typed });
    expect(now.conflicts?.map((c) => [c.keep, c.other].sort())).toEqual([["Milk", "Oat"]]);
  });
});

describe("the last thing an editor did", () => {
  const as = (b: Slice, m: string, role: "viewer" | "editor") => ({ ...slice(b, "g"), members: { ...b.members, [m]: { ...b.members![m], role } } }) as Slice;
  it.each(["made a reader", "leaves", "removed"])("their last push in an app of the workspace stays: %s", async (how) => {
    const { owner, base, ann, bob } = await all(), one: Dev = { c: { ...owner }, b: base };
    const o = await syncApp(one.c, one.b, "n", {}, lib("n", [{ id: "1", t: "Milk" }]));
    const a = await syncApp(ann.c, ann.b, "n", {}, {}), b = await syncApp(bob.c, bob.b, "n", {}, {});
    await syncApp(ann.c, ann.b, "n", a, put(a, [...rows(a, "n"), { id: "2", t: "ANN" }], "n")); // sent, and nobody has read it yet
    if (how === "made a reader") one.b = await go(one.c, one.b, as(one.b, ann.c.me, "viewer"), ["n"]);
    if (how === "leaves") { await syncShare(ann.c, ann.b, slice(ann.b, "g"), undefined, undefined, true); await step(one, ["n"]); }
    if (how === "removed") await move(one, [ann.c.me], ["n"]);
    await step(bob); // Bob comes first: he must not write over it either
    const nb = await syncApp(bob.c, bob.b, "n", b, slice(b, "n")), no = await syncApp(one.c, one.b, "n", o, slice(o, "n"));
    expect([texts(nb, "n"), texts(no, "n")]).toEqual([["ANN", "Milk"], ["ANN", "Milk"]]);
  });
});

describe("someone who may no longer edit: what they had not sent is dropped, counted, and never from doubt", () => {
  const role = async (d: Dev, m: string, r: "viewer" | "editor") => { d.b = await go(d.c, d.b, { ...slice(d.b, "g"), members: { ...d.b.members, [m]: { ...d.b.members![m], role: r } } } as Slice); };
  const start = async () => { const a = await all(); return { ...a, one: { c: { ...a.owner }, b: a.base } as Dev, offline: put(a.ann.b, [{ id: "1", t: "Oat" }, { id: "2", t: "offline" }]) }; };
  it("made a reader: the first round that hears it keeps everything waiting, the next drops it and says how many", async () => {
    const { one, ann, offline } = await start();
    await role(one, ann.c.me, "viewer");
    const heard = await go(ann.c, ann.b, offline);
    expect([heard.waits, heard.dropped, texts(heard)]).toEqual([true, undefined, ["Milk"]]); // `waits`: the device puts nothing over its own copy
    const then = await go(ann.c, heard, offline);
    expect([then.waits, then.dropped, texts(then), then.conflicts]).toEqual([undefined, 2, ["Milk"], []]);
    expect((await go(ann.c, then)).dropped).toBeUndefined();
    await step(one);
    expect(texts(one.b)).toEqual(["Milk"]);
  });
  it("the same in an app of a workspace, after its list is settled", async () => {
    const { owner, base, one, ann } = await start();
    await syncApp(owner, base, "n", {}, lib("n", [{ id: "1", t: "Milk" }, { id: "3", t: "Tea" }]));
    const a = await syncApp(ann.c, ann.b, "n", {}, {}), mine = put(a, [{ id: "1", t: "Milk" }], "n");
    await role(one, ann.c.me, "viewer");
    const list = await go(ann.c, ann.b), first = await syncApp(ann.c, list, "n", a, mine);
    expect([first.waits, first.dropped]).toEqual([true, undefined]);
    const then = await syncApp(ann.c, await go(ann.c, list), "n", first, mine);
    expect([then.waits, then.dropped, texts(then, "n")]).toEqual([undefined, 1, ["Milk", "Tea"]]);
  });
  /** Each of the two lines is offered to the person who typed them. */
  const askedFirst = (got: Slice) => { const offered = JSON.stringify(got.asked ?? []); expect([got.waits, offered.includes("Oat"), offered.includes("offline")]).toEqual([undefined, true, true]); };
  it("made an editor again before the device heard of it: they arrive; after it heard: asked first, nothing goes out", async () => {
    for (const between of [false, true]) {
      const { one, ann, offline } = await start();
      await role(one, ann.c.me, "viewer");
      if (between) ann.b = await go(ann.c, ann.b, offline);
      await role(one, ann.c.me, "editor");
      const got = await go(ann.c, ann.b, offline);
      await step(one);
      if (between) askedFirst(got); // it heard it, so it asks (73404d72a): what was typed as a reader never goes out unasked
      else expect([got.dropped, got.waits]).toEqual([undefined, undefined]);
      expect(texts(one.b)).toEqual(between ? ["Milk"] : ["Oat", "offline"]);
    }
  });
  it("removed and let in again before the device heard of it: they arrive", async () => {
    const { one, ann, offline } = await start(), was = one.b.members![ann.c.me];
    await move(one, [ann.c.me]);
    one.b = await go(one.c, one.b, { ...slice(one.b, "g"), members: { ...one.b.members, [ann.c.me]: was } } as Slice);
    const got = await go(ann.c, ann.b, offline);
    await step(one);
    expect([got.dropped, texts(one.b)]).toEqual([undefined, ["Oat", "offline"]]);
  });
  it("a relay that shows an old state, a damaged one or none: everything waits, however often it asks", async () => {
    const { owner, one, ann, offline } = await start(), at = space(owner.code).id, real = globalThis.fetch, old = await (await real(`${relay}/s/${at}`)).text();
    await role(one, ann.c.me, "viewer");
    const body = JSON.parse(old) as { rev: number; blob: string }, me = { ...ann.c };
    for (const shown of [old, JSON.stringify({ rev: 0 }), JSON.stringify({ rev: 99, blob: `${body.blob.slice(0, -8)}00000000` })]) {
      let b = ann.b; const c = { ...me };
      try {
        globalThis.fetch = (async (u: string, i?: RequestInit) => (String(u).includes(at) && i?.method !== "PUT" ? new Response(shown) : real(u, i))) as typeof fetch;
        for (let i = 0; i < 3; i++) { b = await go(c, b, offline); expect([b.waits, b.dropped]).toEqual([true, undefined]); }
      } finally { globalThis.fetch = real; }
      expect((await go(c, b, offline)).dropped).toBe(2); // only what the owner signed last, seen in the share itself
    }
  });
  it("one owner device takes the right away, another gives it back at once: nothing goes out unasked or is lost, and all agree", async () => {
    const { owner, one, ann, bob, offline } = await start(), two: Dev = { c: { ...owner }, b: one.b };
    await role(one, ann.c.me, "viewer");
    const heard = await go(ann.c, ann.b, offline);
    expect(heard.dropped).toBeUndefined();
    await step(two);
    await Promise.all([role(two, ann.c.me, "editor"), step(one)]);
    const got = await go(ann.c, heard, offline);
    askedFirst(got); // it heard the right was gone, so its lines are offered, not sent (73404d72a)
    for (const d of [one, two, bob]) await step(d);
    expect([one, two, bob].map((d) => [d.b.members![ann.c.me].role, texts(d.b)])).toEqual(Array(3).fill(["editor", ["Milk"]]));
  });
  it("two owner devices decide differently at the same moment: one outcome everywhere, and the edits follow it", async () => {
    const { owner, one, ann, bob, offline } = await start();
    await role(one, ann.c.me, "viewer");
    const two: Dev = { c: { ...owner }, b: one.b };
    await role(one, ann.c.me, "editor"); // the second device still has her as a reader
    await Promise.all([role(one, ann.c.me, "viewer"), role(two, ann.c.me, "editor")]);
    for (const d of [one, two, bob]) await step(d);
    const now = [one, two, bob].map((d) => d.b.members![ann.c.me].role);
    expect(new Set(now).size).toBe(1);
    const first = await go(ann.c, ann.b, offline), then = await go(ann.c, first, first.waits ? offline : slice(first, "g"));
    await step(one);
    expect([then.dropped, texts(one.b)]).toEqual(now[0] === "editor" ? [undefined, ["Oat", "offline"]] : [2, ["Milk"]]);
  });
  it("a share that was closed to one person says so; one the owner ended doesn't", async () => {
    const { one, ann, bob } = await start();
    await move(one, [ann.c.me]);
    await expect(go(ann.c, ann.b)).rejects.toMatchObject({ removed: true });
    await step(bob); await close(one.c);
    await expect(go(bob.c, bob.b)).rejects.toMatchObject({ removed: false });
    expect(unsent(ann.b, put(ann.b, [{ id: "2", t: "x" }]), "g")).toBe(2);
  });
});
