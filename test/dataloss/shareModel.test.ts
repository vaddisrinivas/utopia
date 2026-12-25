// A shared app (shared.ts) under random histories: an owner and two editors on one relay edit, sync, lose answers after the relay took the copy, and type while a round is on the network.
// Every value someone typed is in the shared data at the end, was replaced by someone who saw it, or is an open conflict on somebody's device; and everyone ends with the same data.
// SHARE_RUNS and SHARE_FROM for more histories.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { joinShare, newShare, shareText, slice, syncShare, unseenKept, within, type Share, type Slice } from "@utopia/runtime/session/shared";
import type { Members } from "@utopia/runtime/session/session";
import { canon } from "@utopia/util/json";

type S = Record<string, any>;
type P = { n: number; c: Share; base: Slice; lib: S; open: crdt.Conflict[] };
const RUNS = Number(process.env.SHARE_RUNS) || 5, FROM = Number(process.env.SHARE_FROM) || 0, copy = <T,>(x: T): T => structuredClone(x);
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const tokens = (x: unknown) => new Set(JSON.stringify(x)?.match(/\bv\d+x/g) ?? []);
const START: S = { order: ["g"], apps: { g: { name: "G", utopia: { id: "g" } } }, data: { g: { items: [{ id: "a", t: "A" }, { id: "b", t: "B" }], note: "N" } }, signers: {} };
let relay = "", server: { close(): void }, lose = false, during: (() => void) | undefined;
const real = globalThis.fetch;
beforeAll(async () => {
  Object.assign(process.env, { RELAY_DIR: mkdtempSync(join(tmpdir(), "relay-share-model-")), RELAY_RATE: "1000000000" });
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
  globalThis.fetch = async (u, o) => {
    during?.(); during = undefined;
    const a = await real(u, o);
    if (lose && o?.method === "PUT" && a.ok) { lose = false; throw new TypeError("the answer was lost"); }
    return a;
  };
});
afterAll(() => { globalThis.fetch = real; server.close(); });

/** device.ts `syncShared`, without the library around it. */
async function round(p: P, members?: Members) {
  const sent = slice(p.lib, "g"), part = await syncShare(p.c, p.base, { ...sent, ...(members && { members }) }), mine = slice(p.lib, "g");
  let take: Slice = part;
  const edited = JSON.stringify(mine) !== JSON.stringify(sent);
  if (edited) { const s = crdt.seed(slice(part as never, "g")); crdt.edit(s, sent, mine); take = { ...part, ...(crdt.snapshot(s) as Slice) }; }
  p.lib = within(p.lib as never, "g", take) as S;
  p.open.push(...copy(part.conflicts ?? []));
  p.base = { ...slice(p.lib, "g"), ...(edited && slice(unseenKept(part, sent, mine) as never, "g")), members: part.members, roster: part.roster, head: part.head, asks: part.asks };
}
async function history(seed: number) {
  const r = rng(seed), pick = <T,>(l: T[]): T => l[Math.floor(r() * l.length)]!, log: string[] = [], written = new Set<string>(), replaced = new Set<string>();
  let n = 0;
  const c = newShare(relay, "g"), people: P[] = [{ n: 0, c, base: {}, lib: copy(START), open: [] }];
  crdt.identify("p0", "P0");
  await round(people[0]!);
  for (const i of [1, 2]) {
    const p: P = { n: i, c: joinShare(shareText(c)), base: {}, lib: { order: [], apps: {}, data: {}, signers: {} }, open: [] }, o = people[0]!;
    await round(p); await round(o);
    await round(o, { ...o.base.members, [p.c.me]: { role: "editor", key: o.base.asks![p.c.me]!.key } });
    await round(p);
    people.push(p);
  }
  const act = (p: P) => {
    const next = copy(p.lib), x = next.data.g as S, v = () => `v${++n}x`, one = x.items.length ? pick(x.items as S[]) : undefined, what = pick(["add", "title", "title", "del", "note", "order", "map"]);
    if (what === "add") x.items = r() < 0.5 ? [...x.items, { id: v(), t: v() }] : [{ id: v(), t: v() }, ...x.items];
    else if (what === "title" && one) one.t = v();
    else if (what === "del" && one) x.items = x.items.filter((i: S) => i !== one);
    else if (what === "note") x.note = v();
    else if (what === "order") x.items = [...x.items].reverse();
    else if (what === "map") x.map = { ...x.map, [pick(["x", "y"])]: v() };
    const was = tokens(p.lib.data), is = tokens(x);
    for (const t of was) if (!is.has(t)) replaced.add(t);
    for (const t of is) if (!was.has(t)) written.add(t);
    p.lib = next;
    log.push(`P${p.n} ${what} ${canon(x)}`);
  };
  for (let i = 0; i < 6 + r() * 14; i++) {
    const p = pick(people), q = r();
    crdt.identify(`p${p.n}`, `P${p.n}`);
    if (q < 0.55) act(p);
    else {
      lose = q > 0.85; if (q > 0.7 && q < 0.85) during = () => act(p);
      log.push(`P${p.n} syncs${lose ? ", answer lost" : during ? ", typing meanwhile" : ""}`);
      await round(p).catch((e) => { if (!/answer was lost/.test(String(e?.message ?? e) + String(e?.cause ?? ""))) log.push(`   ${e}`); });
      lose = false; during = undefined;
    }
  }
  for (let i = 0; i < 3; i++) for (const p of people) { crdt.identify(`p${p.n}`, `P${p.n}`); await round(p); }
  const out: string[] = [], there = new Set(people.flatMap((p) => [...tokens(p.lib.data), ...tokens(p.open.map((x) => [x.other, x.keep]))]));
  for (const t of written) if (!there.has(t) && !replaced.has(t)) out.push(`lost ${t}`);
  for (const p of people) if (canon(p.lib.data) !== canon(people[0]!.lib.data)) out.push(`P${p.n} differs: ${canon(p.lib.data)} / ${canon(people[0]!.lib.data)}`);
  return out.length ? [`seed ${seed}`, ...out, ...log] : [];
}
it(`${RUNS} random histories of a shared app: nothing lost, all the same`, async () => {
  const bad: string[][] = [];
  for (let i = FROM; i < FROM + RUNS; i++) { const b = await history(i); if (b.length) bad.push(b); }
  expect(bad.slice(0, 3), `${bad.length} of ${RUNS} failed`).toEqual([]);
}, 3_600_000);
