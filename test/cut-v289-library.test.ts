// The first round after the update from 2.8.9, cut at every write of the device and of the folder. Nothing typed is lost, nothing deleted is back.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, cut, device, deviceParts, Ledger, on, pass, rows, sync, syncOrWait, type App } from "./support/journeyWorld";
import { library, V289 } from "./support/released";
import { parseV1 } from "./support/v1";
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now })); afterAll(() => void vi.useRealTimers());
const made = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const app = "notes", setFile = Map.prototype.set;
let left = Infinity, dead = false; // folder writes until it breaks
cloud.files.set = function (this: Map<string, string>, k: string, v: string) { if (dead) throw new Error("offline"); if (--left < 0) { dead = true; throw new Error("offline"); } return setFile.call(this, k, v) as Map<string, string>; } as never;
async function life(olds: App[], how: "quota" | "dead" | "folder", k: number, plain: boolean) {
  left = Infinity; dead = false; cloud.files.clear(); const led = new Ledger(), code = `cut ${how} ${k} ${plain} apple river stone`;
  const devs = [await device("a", code), await device("b", code)], now = devs.map((d) => d.app);
  devs.forEach((d, i) => { d.disk.store.clear(); if (plain) d.disk.store.set("utopia:storePlain", "1"); d.disk.keys.clear(); d.app = olds[i]!; on(d).setSync({ relay: "folder-only", code }); });
  const [a, b] = devs as [typeof devs[0], typeof devs[0]], save = (d: typeof a, items: object[]) => { pass(5000); on(d).save(app, { ...on(d).data(app), items } as never); };
  on(a).install(made(app)); save(a, [1, 2, 3, 4, 5, 6].map((i) => ({ id: `s${i}`, text: led.fresh(app) }))); for (const d of [a, b, a, b]) await sync(d);
  const edit = (d: typeof a, id: string) => { const o = rows(d, app).find((x) => x.id === id)!; led.set(app, [o.text], "dead"); const t = led.fresh(app); save(d, rows(d, app).map((x) => (x.id === id ? { ...x, text: t } : x))); }, del = (d: typeof a, id: string) => { const o = rows(d, app).find((x) => x.id === id)!; led.set(app, [o.text], "dead"); save(d, rows(d, app).filter((x) => x.id !== id)); };
  const add = (d: typeof a, id: string) => save(d, [...rows(d, app), { id, text: led.fresh(app) }]);
  edit(b, "s1"); del(b, "s2"); add(b, "nb"); edit(a, "s3"); del(a, "s4"); add(a, "na"); // each has unsent edits
  const keep = JSON.stringify([rows(a, app)]);
  a.app = now[0]!; let hit = false;
  if (how === "folder") { left = k; await sync(a).catch(() => undefined); hit = dead; left = Infinity; dead = false; } else hit = (await cut(a, how, k + 1, () => sync(a))).hit;
  const after = JSON.stringify([rows(a, app)]), held = JSON.parse(keep)[0].every((r: { text: string }) => after.includes(r.text)) || hit;
  edit(a, "s5"); await on(b).syncFolder().catch(() => undefined); edit(b, "s6"); // the other goes on, refused or not
  for (let i = 0; i < 2; i++) await syncOrWait(a);
  b.app = now[1]!; for (let i = 0; i < 4; i++) for (const d of devs) await (i < 2 ? syncOrWait(d) : sync(d));
  return { hit, end: [...led.wrong(devs, app), ...(held ? [] : [`a lost it at once ${after}`])] };
}
it("two devices with unsent edits, one updated and cut at any write of its own or of the folder: nothing typed is lost, nothing deleted is back", async () => {
  await device("a", "warm up apple river"); deviceParts(); const old = await library(V289, "a", "b"), red: string[] = [], n: Record<string, number> = {};
  for (const l of old.libs) l.library.syncSoon = (() => undefined) as never;
  try { for (const plain of [false, true]) for (const how of ["quota", "dead", "folder"] as const) for (let k = 0; k < 80; k++) {
    const x = await life(old.libs as unknown as App[], how, k, plain).catch((e: Error) => ({ hit: true, end: [`threw ${e.stack?.split("\n").slice(0, 4).join(" | ")}`] }));
    n[`${how} plain=${plain}`] = k; if (x.end.length) red.push(`${how} ${k} plain=${plain}: ${x.end.join("; ")}`); if (!x.hit) break;
  } } finally { old.done(); }
  expect(red).toEqual([]); expect(Object.keys(n).length).toBe(6); expect(Math.min(...Object.values(n))).toBeGreaterThan(2);
}, 280_000);
