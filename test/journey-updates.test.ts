// What a person's data goes through around an app's file, on two devices (journeyWorld.ts): the app that takes another one's place, a removal and a change at once, an import and a backup on both devices.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { clock, cloud, device, on, pass, rows, sync, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const made = (id: string, meta: object = {}) => parseV1({ name: id, description: "d", utopia: { v: 1, id, ...meta }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
let a: Dev, b: Dev, n = 0;
const texts = (d: Dev, app: string) => rows(d, app).map((r) => r.text).sort(), all = async (times = 3) => { for (let i = 0; i < times; i++) for (const d of [a, b]) await sync(d); };
const add = (d: Dev, app: string, ...t: string[]) => { on(d).save(app, { ...on(d).data(app), items: [...rows(d, app), ...t.map((text) => ({ id: text, text }))] } as never); pass(1000); };
const asked = () => [a, b].map((d) => on(d).conflicts().filter((c) => !c.done).length), trash = (d: Dev) => on(d).trash().map((t) => `${t.id}:${((t.data as { items?: { text: string }[] })?.items ?? []).map((i) => i.text)}`);
beforeEach(async () => {
  cloud.files.clear(); const code = `updates ${++n} apple river stone`; a = await device("a", code); b = await device("b", code);
  on(a).install(made("old")); add(a, "old", "one"); await all(2); expect(texts(b, "old")).toEqual(["one"]);
});
const next = () => made("new", { replaces: ["old"] });
const both = (app: string, want: string[]) => expect({ a: texts(a, app), b: texts(b, app), old: [a, b].map((d) => !!on(d).get("old")), asked: asked(), trash: [trash(a), trash(b)] }).toMatchObject({ a: want, b: want });

it("an app takes another's place here while an entry is added to the old one there", async () => {
  add(b, "old", "two"); on(a).install(next(), undefined, true); await all(); both("new", ["one", "two"]);
});
it("the same, and the other device had sent its entry first", async () => {
  add(b, "old", "two"); await sync(b); on(a).install(next(), undefined, true); await all(4); both("new", ["one", "two"]); await all(); both("new", ["one", "two"]); // (the removal first takes the entry along, and the device that made it says so)
});
it("the same, with the newer app put in on both", async () => {
  add(a, "old", "three"); add(b, "old", "two"); for (const d of [a, b]) on(d).install(next(), undefined, true); await all(); both("new", ["one", "three", "two"]);
});
it("the same, the second device after it has synced", async () => {
  add(b, "old", "two"); on(a).install(next(), undefined, true); await sync(a); await sync(b); on(b).install(next(), undefined, true); await all(); both("new", ["one", "two"]);
});
it("an app removed here while an entry is added there: the entry is in the app, or asked, or in Recently removed", async () => {
  add(b, "old", "two"); on(a).remove("old"); await all(); const has = [a, b].map((d) => texts(d, "old").includes("two") || trash(d).some((t) => t.includes("two")));
  expect({ has, ids: [on(a).ids(), on(b).ids()], asked: asked(), trash: [trash(a), trash(b)] }).toMatchObject({ has: expect.arrayContaining([true]) }); expect(!!on(a).get("old")).toBe(!!on(b).get("old"));
});
it("the same, then put back on the first: both entries are there", async () => {
  add(b, "old", "two"); const undo = a.app.undo.removeApp("old"); await sync(a); await sync(b); undo(); await all(); both("old", ["one", "two"]);
});
it("one backup merged on both devices adds each entry once", async () => {
  add(a, "old", "two"); const file = a.app.backup.backupText(false, 0); on(a).save("old", { items: [{ id: "one", text: "one" }] } as never); pass(1000); await all();
  for (const d of [a, b]) { on(d); d.app.backup.restoreBackup(d.app.backup.parseBackup(file), "merge"); pass(1000); } await all(); both("old", ["one", "two"]); expect(asked()).toEqual([0, 0]);
});
it("a backup replaces everything here; an entry made there since stays", async () => {
  on(a); const file = a.app.backup.backupText(false, 0); add(a, "old", "two"); await all(); add(b, "old", "three"); on(a); a.app.backup.restoreBackup(a.app.backup.parseBackup(file), "replace"); pass(1000); await all(); both("old", ["one", "three"]);
});
it("an app renamed here and changed there keeps the name and the entry", async () => {
  add(b, "old", "two"); on(a).install({ ...on(a).get("old")!, name: "Mine" } as never); await all(); both("old", ["one", "two"]); expect([a, b].map((d) => on(d).get("old")!.name)).toEqual(["Mine", "Mine"]);
});
it("a copy kept beside has the entries, the first goes on alone", async () => {
  on(a); const id = a.app.keepBeside("old"); add(b, "old", "two"); add(a, id, "three"); await all(); both("old", ["one", "two"]); both(id, ["one", "three"]);
});
it("an app moved to another workspace here and there keeps one place and its entries", async () => {
  on(a); const w1 = a.app.ws.create("Home"); a.app.ws.assign(w1, "old", true); await all(); on(b); const w2 = b.app.ws.create("Work"); b.app.ws.assign(w2, "old", true); add(b, "old", "two"); on(a); a.app.ws.rename(w1, "House"); await all();
  both("old", ["one", "two"]); const where = [a, b].map((d) => (on(d), d.app.ws.others().filter((w) => w.apps?.includes("old")).map((w) => w.name))); expect(where).toEqual([["Work"], ["Work"]]);
});
it("a workspace left here stays there, with what is changed in it there", async () => {
  on(a); const w1 = a.app.ws.create("Home"); a.app.ws.assign(w1, "old", true); await all(); on(a); a.app.ws.leave(w1); await all(); on(b); b.app.ws.rename(w1, "House"); await all();
  expect([a, b].map((d) => (on(d), d.app.ws.others().map((w) => w.name)))).toEqual([[], ["House"]]);
});
// An entry the other device never heard of when it removed the app: it isn't written anew by the round that brings the app back. Found by journey-life seed 49; cured with fix/S (c50325043).
it("an app removed there, put back and removed again here, then put back and emptied, stays empty", async () => {
  const back = () => { on(a).untrash(on(a).trash().find((t) => t.id === "old")!.at); pass(1000); }, gone = (d: Dev) => { on(d).remove("old"); pass(1000); };
  add(a, "old", "two"); gone(b); await sync(b); await sync(a); back(); gone(a); await sync(a); back(); on(a).reset("old"); pass(1000); await all(); both("old", []);
});
// An app updates by itself when it is opened after an update of Utopia (useApp.ts `newest`), so nobody has to have meant the second change.
for (const [how, plan] of Object.entries({
  "removed here, then updated there": async () => { on(a).remove("old"); await sync(a); on(b).install({ ...made("old"), name: "newer" } as never, undefined, true); pass(1000); },
  "updated there, then removed here": async () => { on(b).install({ ...made("old"), name: "newer" } as never, undefined, true); pass(1000); on(a).remove("old"); await sync(a); },
})) it(`an app ${how}, is the same on both, with its entries`, async () => { await plan(); await all(); both("old", ["one"]); expect([!!on(a).get("old"), texts(a, "old")]).toEqual([!!on(b).get("old"), texts(b, "old")]); });
it("an app removed here and put in anew, empty, stays empty, though the other device had its entries still", async () => {
  add(a, "old", "two"); await all(); on(a).remove("old"); pass(1000); await sync(a); on(a).install(made("old"), undefined, true); pass(1000); await all(); expect(texts(a, "old")).toEqual([]);
  add(a, "old", "new one"); await all(); both("old", ["new one"]); // (until then the other device shows its own still: no data came for it)
});
it("an entry typed late in the replaced app gets to the new one once: deleted there, it stays away", async () => {
  add(b, "old", "two"); on(a).install(next(), undefined, true); await all(); both("new", ["one", "two"]);
  on(b).save("new", { items: rows(b, "new").filter((r) => r.text !== "two") } as never); pass(1000); await all(); both("new", ["one"]);
});
it("the same after 240 days, when the delete itself is no longer kept", async () => {
  add(b, "old", "two"); on(a).install(next(), undefined, true); await all(4);
  on(b).save("new", { items: rows(b, "new").filter((r) => r.text !== "two") } as never); pass(1000); await all();
  for (let i = 0; i < 8; i++) { pass(30 * 864e5); on(a).install(made(`other${i}`)); await all(2); } both("new", ["one"]);
});
it("an entry deleted in the new app and only ticked in the old one does not come back as an empty line", async () => {
  on(a).install(next(), undefined, true); pass(1000); on(a).save("new", { items: [] } as never); pass(1000); on(b).save("old", { items: [{ id: "one", text: "one", done: true }] } as never); pass(1000); await all(4);
  for (const d of [a, b]) expect(rows(d, "new").filter((r) => !r.text), d.disk.name).toEqual([]);
});
it("a third device's later text of the late entry is in the new app, asked, or in Recently removed", async () => {
  const c = await device("c", `updates ${n} apple river stone`), three = async (times = 3) => { for (let i = 0; i < times; i++) for (const d of [a, b, c]) await sync(d); };
  await three(); on(a).install(next(), undefined, true); pass(1000); add(b, "old", "two"); await sync(b); await sync(c); expect(texts(c, "old")).toContain("two");
  on(c).save("old", { items: rows(c, "old").map((r) => (r.text === "two" ? { ...r, text: "TWO" } : r)) } as never); pass(5000); await sync(a); await sync(a); await three(4);
  for (const d of [a, b, c]) expect(JSON.stringify([rows(d, "new"), on(d).conflicts().filter((x) => !x.done), trash(c)]), d.disk.name).toContain("TWO");
});
it("a late entry changed again before the first text was moved is asked about, or stands", async () => {
  on(b).install(next(), undefined, true); pass(1000); add(a, "old", "v4"); await sync(a); on(a).save("old", { items: rows(a, "old").map((r) => (r.text === "v4" ? { ...r, text: "v5" } : r)) } as never); pass(5000);
  await sync(b); expect(texts(b, "new")).toContain("v4"); await all(4);
  for (const d of [a, b]) expect(JSON.stringify([rows(d, "new"), on(d).conflicts().filter((c) => !c.done)]), d.disk.name).toContain("v5");
});
it("a line changed late in the replaced app is asked about, not lost", async () => {
  on(a).install(next(), undefined, true); on(b).save("old", { items: [{ id: "one", text: "ONE" }] } as never); pass(1000); await all();
  for (const d of [a, b]) expect(JSON.stringify([rows(d, "new"), on(d).conflicts().filter((c) => !c.done && ["old", "new"].includes(c.app))]), d.disk.name).toContain("ONE");
  expect(texts(a, "new")).toEqual(texts(b, "new"));
  const open = (d: Dev) => on(d).conflicts().filter((c) => !c.done), q = open(a).find((c) => JSON.stringify(c.other).includes("ONE") && c.app === "old"); // answered with the late text: it goes on in the new app, as its text or as a question there
  expect(q).toBeTruthy(); on(a).settle(q!.id!, "other"); pass(1000); await all(4); for (const d of [a, b]) expect(JSON.stringify([rows(d, "new"), open(d).filter((c) => c.app === "new")]), d.disk.name).toContain("ONE");
});
it("an app somebody only removed gives its late entries to no app that names it", async () => {
  on(a).install(next()); add(b, "old", "two"); await sync(b); expect(!!on(a).get("old"), "nobody said yes: both are here").toBe(true); on(a).remove("old"); pass(1000); add(b, "old", "three"); await all();
  for (const d of [a, b]) expect(JSON.stringify(on(d).data("new") ?? {}), d.disk.name).not.toMatch(/two|three/);
});
