// An app with its own lock, removed on one device and put back: what another device wrote in it, without knowing of that, stays.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { clock, cloud, device, deviceParts, on as front, pass, rows, sync, syncOrWait, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

deviceParts();
vi.doMock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: {}, Share: {} }));
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());

const app = "notes", MIN = 60_000;
const made = parseV1({ name: app, description: "d", utopia: { v: 1, id: app }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
let last: Dev | undefined;
/** Another device in the hand: the one before locks. */
const on = (d: Dev) => { if (last && last !== d) { front(last); last.app.lock.relock(); } last = d; return front(d); };
const open = async (d: Dev) => { on(d); if (d.app.lock.isLocked(app)) expect(await d.app.lock.unlock(app, app)).toBe(true); return rows(d, app); };
const said = async (d: Dev) => Object.fromEntries((await open(d)).map((r) => [r.id, r.text]));
const save = async (d: Dev, f: (l: { id: string; text: string }[]) => { id: string; text: string }[]) => { const l = await open(d); on(d).save(app, { ...on(d).data(app), items: f(l) } as never); pass(MIN); };
const write = (d: Dev, id: string, text: string) => save(d, (l) => (l.some((r) => r.id === id) ? l.map((r) => (r.id === id ? { id, text } : r)) : [...l, { id, text }]));
const lock = async (d: Dev, to: boolean) => { await open(d); expect(await on(d).setLock(app, to)).toBe(true); pass(MIN); };
const rounds = async (devs: Dev[], n = 3) => { for (let i = 0; i < n; i++) for (const d of devs) { on(d); d.app.lock.relock(); await syncOrWait(d); if (on(d).get(app)) await open(d); } };
const asked = (d: Dev) => on(d).conflicts().filter((c) => c.app === app && !c.done);
let n = 0;
/** Devices that share one app with two texts, all in step. */
async function world(...names: string[]) {
  cloud.files.clear(); last = undefined;
  const devs: Dev[] = [], code = `lock times ${++n} apple river`;
  for (const x of names) { devs.push(await device(x, code)); last = devs.at(-1); }
  on(devs[0]!).install(made); on(devs[0]!).save(app, { items: [{ id: "one", text: "one" }, { id: "two", text: "two" }] }); pass(MIN);
  await rounds(devs, 2);
  return devs;
}
const everywhere = async (devs: Dev[], want: Record<string, string>) => { for (const d of devs) expect([d.disk.name, await said(d), asked(d)]).toEqual([d.disk.name, want, []]); };

describe("an app put back from what was removed here, while another device wrote in it under its lock", () => {
  for (const twice of [false, true]) it(`what was written there is in it${twice ? ", also when it was put back and removed once more before" : ""}`, async () => {
    const [a, b] = await world("a", "b") as [Dev, Dev], back = async () => { on(b); on(b).untrash(on(b).trash().find((t) => t.id === app)!.at); pass(MIN); };
    on(b).remove(app); pass(MIN); await sync(b);
    await write(a, "three", "three"); await lock(a, true); await write(a, "four", "four");
    if (twice) { await back(); on(b).remove(app); pass(MIN); }
    on(a); a.app.lock.relock(); await sync(a); on(b); await sync(b); pass(MIN);
    expect(on(b).ids()).not.toContain(app);
    await back();
    await rounds([b, a]);
    for (const d of [a, b]) for (const t of ["three", "four"]) expect(JSON.stringify(await said(d)) + JSON.stringify(asked(d))).toContain(t);
  }, 60_000);
});
describe("a locked app is removed", () => {
  for (const where of ["on the device that has the lock", "on another, which has it sealed"]) it(`${where}: it goes on both, and put back it is on both again, whole`, async () => {
    const [a, b] = await world("a", "b") as [Dev, Dev];
    await lock(a, true); await write(a, "three", "three"); await rounds([a, b]);
    const [it, other] = where.startsWith("on the") ? [a, b] : [b, a];
    on(it).remove(app); pass(MIN); await rounds([it, other], 2);
    for (const d of [a, b]) expect([d.disk.name, ...on(d).ids()]).toEqual([d.disk.name]);
    on(it).untrash(on(it).trash().find((t) => t.id === app)!.at); pass(MIN); await rounds([it, other]);
    await everywhere([a, b], { one: "one", two: "two", three: "three" });
    on(it).remove(app); pass(MIN); on(it).untrash(on(it).trash().find((t) => t.id === app)!.at); pass(MIN); on(it).remove(app); pass(MIN); // back and gone again before a round
    await rounds([it, other], 2);
    for (const d of [a, b]) expect([d.disk.name, ...on(d).ids()]).toEqual([d.disk.name]);
  }, 60_000);
});
