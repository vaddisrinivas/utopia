// Backups, old copies of a device and new devices among the others of one person, in random order (journeyWorld.ts): what somebody typed and nobody took back is in place or asked about in the end.
// SEEDS=3,8 runs those; N and FROM a range.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, device, dice, image, Ledger, on, pass, putImage, rows, sync, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const made = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const APPS = ["notes", "tasks"];
type Kinds = { backup?: boolean; image?: boolean; join?: boolean; answer?: boolean };
async function life(seed: number, o: Kinds) {
  const r = dice(seed), pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)]!, names = r() < 0.5 ? ["a", "b"] : ["a", "b", "c"], log: string[] = [], led = new Ledger(), code = `moves ${seed} apple river stone`;
  cloud.files.clear(); cloud.on = true;
  const devs: Dev[] = []; for (const n of names) devs.push(await device(n, code));
  for (const id of APPS) { on(devs[0]!).install(made(id)); on(devs[0]!).save(id, { items: [1, 2].map((i) => ({ id: `${id}${i}`, text: led.fresh(id) })) }); pass(1000); }
  for (const d of [...devs, ...devs]) await sync(d);
  const backups: { text: string; had: Record<string, string[]>; from: string }[] = [], images: { d: Dev; i: ReturnType<typeof image>; at: number }[] = [];
  const texts = (d: Dev, app: string) => rows(d, app).map((x) => x.text);
  let row = 0;
  const type = (d: Dev, app: string) => {
    const l = on(d), x = r(), list = rows(d, app), save = (items: object[]) => l.save(app, { ...l.data(app), items } as never), say = (s: string) => log.push(`${d.disk.name} ${app} ${s}`);
    if (x < 0.45 || !list.length) { const t = led.fresh(app), id = `n${++row}`; say(`adds ${id}=${t}`); save([...list, { id, text: t }]); }
    else if (x < 0.75) { const i = pick(list), t = led.fresh(app); say(`${i.id} ${i.text}->${t}`); led.set(app, [i.text], "dead"); save(list.map((y) => (y === i ? { ...y, text: t } : y))); }
    else { const i = pick(list); say(`deletes ${i.id}=${i.text}`); led.set(app, [i.text], "dead"); save(list.filter((y) => y !== i)); }
  };
  const other = async (d: Dev) => {
    const l = on(d), x = r(), me = d.disk.name;
    if (o.backup && x < 0.3) { log.push(`${me} backs up`); backups.push({ text: d.app.backup.backupText(false, 0), had: Object.fromEntries(APPS.map((a) => [a, texts(d, a)])), from: me }); }
    else if (o.backup && x < 0.6 && backups.length) {
      const b = pick(backups), how = pick(["merge", "replace", "app"] as const), app = pick(APPS); log.push(`${me} restores the backup of ${b.from} (${JSON.stringify(b.had)}): ${how} ${how === "app" ? app : ""}`);
      const file = d.app.backup.parseBackup(b.text);
      for (const a of APPS) { if (how === "app" && a !== app) continue; if (how !== "merge") led.set(a, texts(d, a), "dead"); led.set(a, how === "merge" ? b.had[a]!.filter((t) => !texts(d, a).includes(t)) : b.had[a]!, "free"); }
      if (how === "app") d.app.backup.restoreApp(file, app); else d.app.backup.restoreBackup(file, how);
    } else if (o.image && x < 0.7) { log.push(`${me} is copied`); images.push({ d, i: image(d), at: log.length }); }
    else if (o.image && x < 0.9 && images.some((i) => i.d === d)) { const i = pick(images.filter((y) => y.d === d)); await sync(d); await sync(d); log.push(`${me} syncs and is put back as it was at line ${i.at}`); putImage(d, i.i); }
    else if (o.join && x < 0.95) {
      await sync(d); await sync(d); log.push(`${me} is new: only the sync code`); d.disk.store.clear(); d.disk.keys.clear();
      images.splice(0, images.length, ...images.filter((i) => i.d !== d));
      if (r() < 0.5) { const app = pick(APPS), t = led.fresh(app), id = `n${++row}`; on(d).install(made(app)); on(d).save(app, { items: [{ id, text: t }] }); log.push(`   and has ${app} ${id}=${t}`); pass(1000); }
      on(d).setSync({ relay: "folder-only", code }); await sync(d);
    } else if (o.answer) { const c = l.conflicts().filter((y) => !y.done); if (!c.length) return; const q = pick(c), how = pick(["keep", "other"] as const); log.push(`${me} answers ${q.path}: ${how} (${JSON.stringify(q.other)} / ${JSON.stringify(q.keep)})`); for (const m of JSON.stringify([q.other, q.keep]).matchAll(/v\d+/g)) led.set(q.app, [m[0]], "free"); l.settle(q.id!, how); }
  };
  for (let i = 0; i < 20; i++) { const d = pick(devs), x = r(); pass(1000 + Math.floor(r() * 60_000)); if (x < 0.35) { log.push(`${d.disk.name} syncs`); await sync(d); } else if (x < 0.7) type(d, pick(APPS)); else await other(d); }
  for (let i = 0; i < 4; i++) for (const d of devs) await sync(d);
  const end = APPS.flatMap((app) => led.wrong(devs, app)), state = () => JSON.stringify(devs.map((d) => [on(d).snapshot().data, on(d).conflicts().length])), was = state();
  for (const d of devs) await sync(d);
  if (state() !== was) end.push("not at rest");
  return { end, log, asked: devs.reduce((n, d) => n + on(d).conflicts().length, 0) };
}
const seeds = process.env.SEEDS?.split(",").map(Number) ?? Array.from({ length: Number(process.env.N ?? 6) }, (_, i) => Number(process.env.FROM ?? 1) + i);
const run = async (o: Kinds) => {
  const red: string[] = []; let asked = 0;
  for (const s of seeds) { const x = await life(s, o).catch((e: Error) => ({ end: [`threw ${e.stack?.split("\n").slice(0, 6).join("\n")}`], log: [] as string[], asked: 0 })); asked += x.asked; if (x.end.length) red.push(`seed ${s}: ${x.end.join("; ")}\n   ${x.log.join("\n   ")}`); }
  if (process.env.SAY) process.stderr.write(`${seeds.length} lives, ${asked} questions, ${red.length} red: ${red.map((x) => x.split("\n")[0]).join("\n")}\n`);
  expect(red.slice(0, 3).join("\n\n")).toBe("");
};
it("a backup put back where newer entries are", () => run({ backup: true }), 300_000);
it("a device put back from an old copy of itself", () => run({ image: true }), 300_000);
it("a new device joins", () => run({ join: true, answer: true }), 300_000);
