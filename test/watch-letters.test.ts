// A count changed on the watch and on its phone while they are apart: a conflict shows both numbers; never one of them in silence. Letters late, doubled or crossed take nothing back.
// The phone is the real library, the watch the real bundle in a bare context (quickjs has no crypto).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { outbox, readSync } from "@utopia/runtime/watchSync";
import { fromParts, fromWatch, toWatch, type Io } from "@utopia/device/watchsync";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
const devices = { a: new Map<string, string>() };
const store = devices.a;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library } = await import("@utopia/device/device");
const BUTTONS = ["more", "inc", "seven", "away"], own = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")), plus = (at: string) => ({ "@call": "add", args: { a: { "@path": at }, b: 1 } });
const cups = parsePackage({ ...own, name: "Cups", tests: undefined, messages: [
    { version: "1.0", createSurface: { ...own.messages[0].createSurface, components: [{ id: "root", component: "Column", children: BUTTONS }, ...BUTTONS.flatMap((b) => [{ id: b, component: "Button", child: `${b}_t`, action: { event: { name: b } } }, { id: `${b}_t`, component: "Text", text: b }])], dataModel: { ...own.messages[0].createSurface.dataModel, cups: [], total: 0 } } },
  ], utopia: { ...own.utopia, id: "my-cups", computed: {}, widget: undefined, schedule: undefined, actions: { away: [{ op: "if", when: true, then: [{ op: "remove-item", path: "/cups", id: "tea" }] }], more: [{ op: "merge", path: "/cups", id: "tea", with: { n: plus("/cups/0/n") } }], inc: [{ op: "add", path: "/total", value: plus("/total") }], seven: [{ op: "merge", path: "/cups", id: "tea", with: { n: { "@call": "add", args: { a: 7, b: { "@path": "/cups/0/n" } } } } }] } } });


const out = join(mkdtempSync(join(tmpdir(), "watch-taps-")), "runtime.js");
execFileSync("node", ["scripts/watch-bundle.mjs", out]);
const ID = "my-cups", code = readFileSync(out, "utf8");
type W = Record<string, (...a: unknown[]) => any>;
let kv: Record<string, string>, w: W;
const wear = () => {
  const ctx = vm.createContext({ host: { get: (k: string) => kv[k] ?? null, set: (k: string, v: string) => void (kv[k] = v), now: () => Date.now(), random: Math.random, fetch: () => undefined }, console, queueMicrotask });
  vm.runInContext(code, ctx);
  w = (ctx as unknown as { utopiaWatch: W }).utopiaWatch;
  w.open!(JSON.stringify(cups));
};
const io: Io = { data: (id) => library.data(id), save: (id, d) => library.save(id, d as never), get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v), keep: (found) => library.keepBoth(found), backup: () => undefined };
const phone = { data: () => library.data(ID)! as any, act: (name: string, e = {}) => new AppRuntime(cups, library.data(ID), { save: (d) => void library.save(ID, d) }).run(cups.utopia.actions![name] as never, e) };
const press = (label: string) => { const f = (x: any): any => (x.label === label ? x : (x.kids ?? []).map(f).find(Boolean)); return w.act!(f(JSON.parse(w.screen!()).tree).ev); };
const watch = { data: () => JSON.parse(w.data!()) };
/** A letter from one to the other, as it is on arrival. */
const toPhone = () => { const l = JSON.parse(w.syncOut!(ID, 1)); return () => l.letters?.forEach((x: string) => fromWatch(io, ID, readSync(x)!.data)); };
const toWrist = () => { const l = toWatch(io, ID, 1); return () => l!.letters.forEach((x) => w.merge!(readSync(x)!.data)); };
const settled = () => { for (let i = 0; i < 3; i++) { toPhone()(); toWrist()(); } };
const n = () => [phone.data().cups[0].n, watch.data().cups[0].n, phone.data().total, watch.data().total];
const asked = () => library.conflicts().filter((c) => !c.done).map((c) => [c.path, ...[c.other, c.keep].sort((x, y) => Number(x) - Number(y))]);

beforeEach(() => {
  store.clear(); kv = {};
  library.install(cups); library.save(ID, { cups: [{ id: "tea", name: "Tea", n: 5 }], total: 5 });
  wear(); toWrist()(); settled();
});

for (const first of ["phone", "watch", "both at once"]) {
  const meet = () => { if (first === "both at once") { const a = toPhone(), b = toWrist(); a(); b(); } else (first === "phone" ? toWrist : toPhone)()(); settled(); };
  it(`a number set on the one and tapped on the other, the ${first} heard first: both numbers are shown once, and either can be picked`, async () => {
    for (const setter of ["phone", "watch"]) for (const pick of ["keep", "other"] as const) {
      const had = asked().length, base = n()[0];
      if (setter === "phone") { library.save(ID, { ...phone.data(), cups: [{ ...phone.data().cups[0], n: base + 7 }] }); await press("more"); } else { await press("seven"); await phone.act("more"); }
      meet();
      const at = `${setter} set, ${pick}`, c = library.conflicts().find((x) => !x.done)!; expect([at, n()[0], n()[1], asked().slice(had)]).toEqual([at, c.keep, c.keep, [["my-cups/cups/tea/n", base + 1, base + 7]]]);
      library.settle(c.id!, pick); settled();
      expect([at, n()[0], n()[1], asked()]).toEqual([at, c[pick], c[pick], []]);
    }
  });
}

it("a number set differently on both, the watch having heard the phone first: the watch's is not dropped in silence", async () => {
  library.save(ID, { ...phone.data(), cups: [{ ...phone.data().cups[0], n: 20 }] }); await press("seven");
  toWrist()(); settled();
  expect([...n().slice(0, 2), asked()]).toEqual([20, 20, [["my-cups/cups/tea/n", 12, 20]]]);
});

it("a damaged note of the clashes told doesn't stop the watch's data", async () => {
  for (const bad of ["{oops", "null", "[]", '{"told":5,"own":{}}']) {
    store.set(`utopia:watchClash:${ID}`, bad); const was = n()[0];
    await press("more"); toPhone()(); settled();
    expect([bad, ...n().slice(0, 2)]).toEqual([bad, was + 1, was + 1]);
  }
});

it("an older letter after a newer one, or one letter twice, changes nothing on either side", async () => {
  const name = (v: string) => library.save(ID, { ...phone.data(), cups: [{ ...phone.data().cups[0], name: v }] }), names = () => [phone.data().cups[0].name, watch.data().cups[0].name];
  name("Green"); const old = toWrist(); name("Black"); toWrist()(); old();
  expect(names()).toEqual(["Black", "Black"]);
  w.write!("/done", "true"); const was = toPhone(); w.write!("/done", "false"); toPhone()(); was(); was(); settled();
  expect([phone.data().done, watch.data().done, ...names(), asked()]).toEqual([false, false, "Black", "Black", []]);
  await press("seven"); const one = toPhone(); await phone.act("more"); one(); const [now, open] = [n()[0], asked()]; one();
  expect([n()[0], asked()]).toEqual([now, open]); // not the watch's number the second time
});

it("what the phone sent while the app was shut: the newest is kept, whichever came last", () => {
  const letter = (v: string) => { library.save(ID, { ...phone.data(), cups: [{ ...phone.data().cups[0], name: v }] }); return readSync(toWatch(io, ID, 1)!.letters[0]!)!.data; };
  const old = letter("Green"), now = letter("Black"); w.hold!(ID, now); w.hold!(ID, old); wear();
  expect(watch.data().cups[0].name).toBe("Black");
});

for (const [runs, big] of [[300, ""], [40, "x".repeat(9000)]] as const) it(`${runs} random exchanges, ${big ? "in parts, " : ""}letters shuffled and doubled: every count is right, and nobody's own edit goes back`, async () => {
  for (let seed = 1; seed <= runs; seed++) {
    let r = seed; const rnd = (k: number) => (r = (r * 48271) % 2147483647) % k;
    kv = {}; wear();
    let d: any = { cups: [{ id: "tea", name: "0", n: 5 }], total: 5, done: false, big }, sum = 5, total = 5, asks = 0;
    const small = new Map<string, string>(), mail: string[][] = [[], []], own = { name: "0", done: false };
    const mem: Io = { data: () => d, save: (_, x) => void (d = x), get: (k) => small.get(k) ?? null, set: (k, v) => void small.set(k, v), keep: (f) => void (asks += f.length), backup: () => undefined };
    const read = (i: number, k: number, again = false) => { const [x] = again ? [mail[i]![k]] : mail[i]!.splice(k, 1); if (!x) return;
      const one = readSync(x)?.data;
      if (one) return void (i ? w.merge!(one) : fromWatch(mem, ID, one));
      const got = i ? JSON.parse(w.receive!(x)) : fromParts(mem, outbox(mem), x); // a part, or the answer to one
      if (i && got.data) { const text = w.held!(ID); if (text) w.merge!(text); }
      if (got?.ack) mail[1 - i]!.push(got.ack);
    };
    const send = (i: number) => { for (const x of i ? JSON.parse(w.syncOut!(ID, 1)).letters ?? [] : toWatch(mem, ID, 1)!.letters) mail[1 - i]!.push(x); };
    const all = () => { for (let k = 0; k < 6; k++) for (const i of [0, 1]) { send(i); while (mail[0]!.length + mail[1]!.length) for (const j of [0, 1]) read(j, 0); } };
    all();
    for (let k = 0; k < 40; k++) {
      const i = rnd(2), what = rnd(8);
      if (what < 2) { if (i) { total++; await press("inc"); } else { sum++; d = { ...d, cups: [{ ...d.cups[0], n: d.cups[0].n + 1 }] }; } } // each side has a count of its own
      else if (what === 2) { if (i) w.write!("/done", String(own.done = !own.done)); else d = { ...d, cups: [{ ...d.cups[0], name: own.name = String(rnd(3)) }] }; }
      else if (what < 5) send(i);
      else if (mail[i]!.length) read(i, rnd(mail[i]!.length), !rnd(3));
      expect([seed, k, d.cups[0].name, watch.data().done ?? false]).toEqual([seed, k, own.name, own.done]);
    }
    for (const i of [0, 1]) while (mail[i]!.length) read(i, rnd(mail[i]!.length));
    all();
    const it = watch.data(); expect([seed, d.cups[0].n, it.cups[0].n, d.total, it.total, d.cups[0].name, it.cups[0].name, d.done, it.done ?? false, asks]).toEqual([seed, sum, sum, total, total, own.name, own.name, own.done, own.done, 0]);
  }
}, 120_000);

for (const first of ["phone", "watch"]) for (const gone of ["phone", "watch"]) for (const pick of ["the cup", "no cup"]) it(`a cup deleted on the ${gone} and tapped on the other, the ${first} heard first, "${pick}" picked: that is what both have`, async () => {
  const cup = { id: "tea", name: "Tea", n: 5 }, meet = () => { (first === "phone" ? toWrist : toPhone)()(); settled(); };
  if (gone === "phone") { library.save(ID, { ...phone.data(), cups: [] }); await press("more"); } else { await phone.act("more"); await press("away"); }
  meet();
  const seen = () => [phone.data().cups, watch.data().cups].map((l) => l.map((c: any) => [c.id, c.name, c.n]));
  expect(seen()).toEqual([[["tea", "Tea", 6]], [["tea", "Tea", 6]]]);
  const open = library.conflicts().filter((c) => !c.done), c = open.find((x) => x.cell === "n") ?? open[0]!;
  expect(open.length).toBeGreaterThan(0);
  library.settle(c.id!, !!c.gone === (pick === "no cup") ? "other" : "keep"); settled();
  const want = pick === "no cup" ? [] : [[cup.id, cup.name, 6]];
  expect([seen(), asked()]).toEqual([[want, want], []]);
  library.settle(c.id!, "undo"); settled(); expect(seen()).toEqual([[["tea", "Tea", 6]], [["tea", "Tea", 6]]]);
});
