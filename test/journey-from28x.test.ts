// Devices that ran the released 2.8.8 and 2.8.9 (built from git, support/released.ts) and are updated one after the other in the middle of random use (journeyWorld.ts): nothing typed is lost, doubled or back. Once an updated one has synced, the other is refused until its own update (ADR 0198) and keeps what it has. SEEDS=3,8 runs those; N and FROM a range.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, device, deviceParts, dice, Ledger, on, pass, rows, sync, type App } from "./support/journeyWorld";
import { library, V289 } from "./support/released";
import { parseV1 } from "./support/v1";

const RELEASED = { "2.8.8": "v2.8.8", "2.8.9": V289 }, APPS = ["notes", "tasks"];
const REFUSED = /Another of your devices uses a newer Utopia/; // what an old device's round ends in once an updated one has synced
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const made = (id: string, name = id) => parseV1({ name, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
async function life(seed: number, olds: App[]) {
  const r = dice(seed), pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, log: string[] = [], led = new Ledger(), gone = new Set<string>() /* went with the whole app */, fresh = [false, false] /* updated, and no round since */, code = `from ${seed} apple river stone`;
  cloud.files.clear();
  const devs = [await device("a", code), await device("b", code)], now = devs.map((d) => d.app), old = new Set(devs);
  let raised = false;
  const round = async (d: (typeof devs)[number]) => {
    if (!raised || !old.has(d)) { await sync(d); raised ||= !old.has(d); return; }
    await expect(sync(d)).rejects.toThrow(REFUSED); log.push(`${d.disk.name} is refused`);
  };
  devs.forEach((d, i) => { d.disk.store.clear(); d.disk.keys.clear(); d.app = olds[i]!; on(d).setSync({ relay: "folder-only", code }); });
  const update = (i: number) => { const d = devs[i]!; if (!old.delete(d)) return; log.push(`${d.disk.name} is updated`); d.app = now[i]!; fresh[i] = true; for (const app of APPS) if (on(d).get(app)) { on(d).install(made(app, "newer"), undefined, true); led.set(app, [...gone].filter((x) => rows(d, app).some((y) => y.text === x)), "free"); } }; // an app updated here and removed there stays, whole (ADR 0093)
  for (const id of APPS) { on(devs[0]!).install(made(id)); on(devs[0]!).save(id, { items: [1, 2].map((i) => ({ id: `${id}${i}`, text: led.fresh(id) })) } as never); pass(1000); }
  for (const d of [...devs, ...devs]) await sync(d);
  let row = 0;
  for (let i = 0; i < 22; i++) {
    const at = Math.floor(r() * 2), d = devs[at]!, l = on(d), app = pick(APPS), x = r(), me = d.disk.name, list = rows(d, app), save = (items: object[]) => void on(d).save(app, { ...on(d).data(app), items } as never); pass(1000 + Math.floor(r() * 60_000));
    if (x < 0.35) { log.push(`${me} syncs`); await round(d); fresh[at] = false; } else if (x < 0.43) update(at);
    else if (!l.get(app)) { const t = l.trash().find((y) => y.id === app); if (t) { log.push(`${me} puts ${app} back`); led.set(app, ((t.data as { items?: { text: string }[] })?.items ?? []).map((y) => y.text), "free"); l.untrash(t.at); } }
    else if (x < 0.65 || !list.length) { const t = led.fresh(app), id = `n${++row}`; log.push(`${me} ${app} adds ${id}=${t}`); save([...list, { id, text: t }]); }
    else if (x < 0.8) { const o = pick(list), t = led.fresh(app); log.push(`${me} ${app} ${o.id} ${o.text}->${t}`); led.set(app, [o.text], "dead"); gone.delete(o.text); save(list.map((y) => (y === o ? { ...y, text: t } : y))); }
    else if (x < 0.93) { const o = pick(list); log.push(`${me} ${app} deletes ${o.id}=${o.text}`); led.set(app, [o.text], "dead"); gone.delete(o.text); save(list.filter((y) => y !== o)); }
    else { log.push(`${me} removes ${app}`); led.set(app, list.map((y) => y.text), fresh[1 - at] ? "free" : "dead"); list.forEach((y) => gone.add(y.text)); l.remove(app); }
  }
  for (const i of [0, 1]) { update(i); await round(devs[i]!); } for (let i = 0; i < 4; i++) for (const d of devs) await sync(d);
  const end = APPS.flatMap((app) => { const has = devs.filter((d) => on(d).get(app)); return has.length === 2 ? led.wrong(devs, app) : has.length ? [`${app}: only on ${has[0]!.disk.name}`] : []; });
  return { end, log, asked: devs.reduce((n, d) => n + on(d).conflicts().length, 0) };
}
const seeds = process.env.SEEDS?.split(",").map(Number) ?? [...Array.from({ length: Number(process.env.N ?? 6) }, (_, i) => Number(process.env.FROM ?? 1) + i), 35]; // 35: an entry deleted after its app was put back (putback-289.test.ts)
for (const [name, commit] of Object.entries(RELEASED)) it(`from ${name}`, async () => {
  await device("a", "warm up apple river"); deviceParts(); const made = await library(commit, "a", "b"), red: string[] = []; let asked = 0;
  for (const l of made.libs) l.library.syncSoon = (() => undefined) as never;
  try { for (const s of seeds) { const x = await life(s, made.libs as unknown as App[]).catch((e: Error) => ({ end: [`threw ${e.stack?.split("\n").slice(0, 6).join("\n")}`], log: [] as string[], asked: 0 })); asked += x.asked; if (x.end.length) red.push(`seed ${s}: ${x.end.join("; ")}\n   ${x.log.join("\n   ")}`); } } finally { made.done(); }
  if (process.env.SAY) process.stderr.write(`${name}: ${seeds.length} lives, ${asked} questions, ${red.length} red: ${red.map((x) => x.split("\n")[0]).join("\n")}\n`);
  expect(red.slice(0, 3).join("\n\n")).toBe("");
}, 300_000);
// An app takes another's place (ADR 0093): an entry typed late in the old one with the released version gets to the new one, once, after both are updated. `before`: the released one did the replacing.
for (const [name, commit] of Object.entries(RELEASED)) for (const before of [true, false]) it(`an entry typed late in an app replaced ${before ? "before" : "after"} the update from ${name}`, async () => {
  await device("a", "warm up apple river"); deviceParts(); const built = await library(commit, "a", "b"), next = () => parseV1({ ...JSON.parse(JSON.stringify(made("notes"))), name: "better", utopia: { v: 1, id: "better", replaces: ["notes"] } });
  for (const l of built.libs) l.library.syncSoon = (() => undefined) as never;
  try {
    cloud.files.clear(); const code = `replaced ${before} apple river stone`, devs = [await device("a", code), await device("b", code)] as const, [a, b] = devs, now = devs.map((d) => d.app);
    devs.forEach((d, i) => { d.disk.store.clear(); d.disk.keys.clear(); d.app = built.libs[i] as unknown as App; on(d).setSync({ relay: "folder-only", code }); });
    const all = async () => { for (let i = 0; i < 4; i++) for (const x of devs) await sync(x); }, texts = () => devs.map((x) => rows(x, "better").map((r) => r.text).sort());
    on(a).install(made("notes")); on(a).save("notes", { items: [{ id: "one", text: "one" }] } as never); pass(1000); await all();
    on(b).save("notes", { items: [...rows(b, "notes"), { id: "two", text: "two" }] } as never); pass(1000);
    if (before) { on(a).install(next(), undefined, true); pass(1000); await all(); }
    devs.forEach((d, i) => { d.app = now[i]!; });
    if (!before) { on(a).install(next(), undefined, true); pass(1000); }
    await all(); expect(texts()).toEqual([["one", "two"], ["one", "two"]]);
    on(b).save("better", { items: [{ id: "one", text: "one" }] } as never); pass(1000); await all(); expect(texts(), "deleted there").toEqual([["one"], ["one"]]);
  } finally { built.done(); }
}, 300_000);
