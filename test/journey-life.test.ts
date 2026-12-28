// An app's whole life on two or three devices of one person, in random order (journeyWorld.ts): entries added, changed, deleted, the app removed, put back at once or later, emptied and undone,
// rounds in any order, the disk full or the power cut in the middle. SEEDS=3,8 runs those; N and FROM a range.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, cut, device, dice, Ledger, on, pass, rows, sync, syncOrWait, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
export const made = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const APPS = ["notes", "tasks"];
async function life(seed: number, o: { faults: boolean; removes: boolean }) {
  const r = dice(seed), pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, names = r() < 0.5 ? ["a", "b"] : ["a", "b", "c"], log: string[] = [], led = new Ledger();
  cloud.files.clear(); cloud.on = true;
  const devs: Dev[] = []; for (const n of names) devs.push(await device(n, `life ${seed} apple river stone`));
  for (const id of APPS) { on(devs[0]!).install(made(id)); on(devs[0]!).save(id, { items: [1, 2].map((i) => ({ id: `${id}${i}`, text: led.fresh(id) })) }); pass(1000); }
  for (const d of [...devs, ...devs]) await sync(d);
  const undos: { d: Dev; app: string; texts: string[]; what: string; back: () => void }[] = [];
  let row = 0;
  const act = async (d: Dev, app: string): Promise<void> => {
    const l = on(d), x = r(), here = !!l.get(app), list = rows(d, app), texts = list.map((i) => i.text), save = (items: object[]) => l.save(app, { ...l.data(app), items } as never) !== false;
    const say = (s: string) => log.push(`${d.disk.name} ${s}`);
    if (!here) {
      const t = l.trash().find((y) => y.id === app); if (!t || x < 0.5) return;
      const had = ((t.data as { items?: { text: string }[] })?.items ?? []).map((i) => i.text); say(`puts ${app} back`); l.untrash(t.at); led.set(app, had, "free"); return;
    }
    if (x < 0.4) { const t = led.fresh(app), id = `n${++row}`; say(`${app} adds ${id}=${t}`); if (!save([...list, { id, text: t }])) led.set(app, [t], "free"); }
    else if (x < 0.6 && list.length) { const i = pick(list), t = led.fresh(app); say(`${app} ${i.id} ${i.text}->${t}`); led.set(app, [i.text], "dead"); if (!save(list.map((y) => (y === i ? { ...y, text: t } : y)))) led.set(app, [t, i.text], "free"); }
    else if (x < 0.75 && list.length) { const i = pick(list); say(`${app} deletes ${i.id}=${i.text}`); led.set(app, [i.text], "dead"); if (!save(list.filter((y) => y !== i))) led.set(app, [i.text], "free"); else undos.push({ d, app, texts: [i.text], what: `the delete of ${i.id}`, back: () => void on(d).save(app, { ...on(d).data(app), items: [...rows(d, app), i] } as never) }); }
    else if (x < 0.85 && undos.length) { const u = undos.pop()!; if (!on(u.d).get(u.app) && !u.what.startsWith("rem")) return; if (rows(u.d, u.app).some((y) => u.texts.includes(y.text))) return; log.push(`${u.d.disk.name} undoes ${u.what}`); led.set(u.app, u.what.startsWith("reset") ? rows(u.d, u.app).map((y) => y.text) : [], "free"); /* known: what came since goes (claims/data.txt, undo.ts) */ u.back(); led.set(u.app, u.texts, "free"); }
    else if (x < 0.92 && o.removes) { say(`removes ${app}`); led.set(app, texts, "dead"); undos.push({ d, app, texts, what: `remove of ${app}`, back: d.app.undo.removeApp(app) }); }
    else if (o.removes) { say(`empties ${app}`); led.set(app, texts, "dead"); undos.push({ d, app, texts, what: `reset of ${app}`, back: d.app.undo.resetData(app) }); }
  };
  for (let i = 0; i < 22; i++) {
    const d = pick(devs), app = pick(APPS), x = r(); pass(1000 + Math.floor(r() * 60_000));
    if (x < 0.4) {
      if (o.faults && r() < 0.35) { const mode = pick(["quota", "dead"] as const), n = 1 + Math.floor(r() * 25); log.push(`${d.disk.name} syncs, ${mode} at write ${n}`); const c = await cut(d, mode, n, () => sync(d)); if (c.error) log.push(`   ${(c.error as Error).message}`); }
      else { log.push(`${d.disk.name} syncs`); await syncOrWait(d); }
    } else await act(d, app);
  }
  for (let i = 0; i < 5; i++) for (const d of devs) await (i < 2 ? syncOrWait : sync)(d);
  const end = APPS.flatMap((app) => { const has = devs.filter((d) => on(d).get(app)); return has.length === devs.length ? led.wrong(devs, app) : has.length ? [`${app}: only on ${has.map((d) => d.disk.name)}`] : []; });
  const before = JSON.stringify(devs.map((d) => [on(d).snapshot().data, on(d).conflicts().length])); for (const d of devs) await sync(d);
  if (JSON.stringify(devs.map((d) => [on(d).snapshot().data, on(d).conflicts().length])) !== before) end.push("not at rest");
  return { end, log, asked: devs.reduce((n, d) => n + on(d).conflicts().length, 0) };
}
const seeds = process.env.SEEDS?.split(",").map(Number) ?? Array.from({ length: Number(process.env.N ?? 6) }, (_, i) => Number(process.env.FROM ?? 1) + i);
const run = async (o: Parameters<typeof life>[1]) => {
  const red: string[] = []; let asked = 0;
  for (const s of seeds) { const x = await life(s, o).catch((e: Error) => ({ end: [`threw ${e.stack?.split("\n").slice(0, 6).join("\n")}`], log: [] as string[], asked: 0 })); asked += x.asked; if (x.end.length) red.push(`seed ${s}: ${x.end.join("; ")}\n   ${x.log.join("\n   ")}`); }
  if (process.env.SAY) process.stderr.write(`${seeds.length} lives, ${asked} questions, ${red.length} red: ${red.map((x) => x.split("\n")[0]).join("\n")}\n`);
  expect(red.slice(0, 3).join("\n\n")).toBe("");
};
it("entries and rounds in any order", () => run({ faults: false, removes: false }), 300_000);
it("with the app removed, put back and emptied", () => run({ faults: false, removes: true }), 300_000);
it("with a full disk or a power cut in the middle of rounds", () => run({ faults: true, removes: false }), 300_000);
