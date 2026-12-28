// "Keep files readable": of a locked app nothing a person can read lies in any file of the folder, whichever version wrote it and whoever has the key.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { clock, cloud, device, deviceParts, on as front, pass, rows, sync as round, type Dev } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";
import { asBefore } from "./support/readableRows";

deviceParts();
vi.doMock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: {}, Share: {} }));
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
vi.setConfig({ testTimeout: 120_000 });

type Phone = Dev & { lock: typeof import("@utopia/sync/applock"); hold: typeof import("@utopia/sync/hold") };
const parts = new Map<string, Pick<Phone, "lock" | "hold">>();
let last: Phone | undefined;
/** `d` comes to the front, everything shut, as after a start. */
const on = (d: Phone) => { if (last && last !== d) { front(last); last.lock.relock(); } last = d; return front(d); };
async function phone(name: string, code: string): Promise<Phone> {
  const d = await device(name, code);
  if (!parts.has(name)) parts.set(name, { lock: await import("@utopia/sync/applock"), hold: await import("@utopia/sync/hold") });
  d.disk.store.set("utopia:storePlain", "1");
  return { ...d, ...parts.get(name)! };
}
const sync = async (...all: Phone[]) => { for (const d of all) { on(d); d.lock.relock(); await round(d); } };
const app = parseV1({ name: "notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const type = async (d: Phone, text: string) => { on(d); if (d.lock.isLocked("notes")) await d.lock.unlock("notes", "notes"); on(d).save("notes", { items: [{ id: "one", text }] } as never); pass(1000); };
const SECRET = /SECRET[AB]/g;
const lying = () => [...cloud.files].filter(([, t]) => t.match(SECRET)).map(([n]) => n);
const asked = async (d: Phone) => { on(d); await d.lock.unlock("notes", "notes"); return on(d).allConflicts().filter((c) => !c.done).map((c) => [c.keep, c.other].sort()); };
let n = 0;
/** Two phones with one question about a locked app; `late`: b had typed before it heard of the lock. */
async function twoWithAQuestion(late = false) {
  cloud.files.clear(); last = undefined;
  const code = `lock folder ${++n} river stone`, a = await phone("a", code), b = await phone("b", code);
  on(a).install(app); on(a).save("notes", { items: [{ id: "one", text: "start" }] } as never); pass(1000);
  await sync(a, b, a);
  on(a); await on(a).setLock("notes", true); pass(1000);
  if (!late) await sync(a, b);
  await type(a, "SECRETA"); await type(b, "SECRETB");
  await sync(a, b, a);
  await asked(a); await sync(a);
  return { a, b, code };
}
beforeEach(() => void (n += 1));

it.each([false, true])("an open question about it is sealed in the folder, asked on both devices, and closed on both by one answer (typed before the lock was known: %s)", async (late) => {
  const { a, b } = await twoWithAQuestion(late);
  expect(lying()).toEqual([]);
  expect([await asked(a), await asked(b)]).toEqual([[["SECRETA", "SECRETB"]], [["SECRETA", "SECRETB"]]]);
  on(a); await a.lock.unlock("notes", "notes"); const q = on(a).allConflicts().find((c) => !c.done)!;
  on(a).settle(q.id!, "keep"); pass(1000);
  await sync(a, b, a);
  expect([lying(), await asked(a), await asked(b)]).toEqual([[], [], []]);
  expect(await shown(b)).toEqual(await shown(a));
});
it("a round with nothing new writes no file, and two devices don't write over each other", async () => {
  const { a, b } = await twoWithAQuestion();
  await sync(a, b, a, b);
  const was = new Map(cloud.files);
  await sync(a, b, a, b, b, a);
  expect([...cloud.files].filter(([f, t]) => was.get(f) !== t).map(([f]) => f)).toEqual([]);
});
it.each([false, true])("what 2.8.9 left readable is replaced by the next round, with the question and its texts kept (answered: %s)", async (done) => {
  const { a, b } = await twoWithAQuestion();
  if (done) { on(a); await a.lock.unlock("notes", "notes"); on(a).settle(on(a).allConflicts().find((c) => !c.done)!.id!, "keep"); pass(1000); }
  await sync(a, b, a);
  asBefore(cloud.files, JSON.parse(JSON.stringify((await opened(a)).nearWire())) as never);
  expect(lying()).toEqual(["utopia.crdt.json"]);
  await sync(b);
  expect(lying()).toEqual([]);
  await sync(a, b);
  expect([lying(), await asked(a), await asked(b)]).toEqual(done ? [[], [], []] : [[], [["SECRETA", "SECRETB"]], [["SECRETA", "SECRETB"]]]);
});
const shown = async (d: Phone) => { await opened(d); return rows(d, "notes"); };
const opened = async (d: Phone) => { on(d); await d.lock.unlock("notes", "notes"); return on(d); };
it("changes that are held for a choice keep a locked app's texts sealed on the device, say no more than that they are locked while it is shut, and come in whole", async () => {
  const { a, b } = await twoWithAQuestion(), { load } = await import("@utopia/runtime/session/crdt");
  const content = JSON.parse(JSON.stringify(((await opened(a)).nearWire() as { crdt: unknown }).crdt)) as unknown, disk = () => b.disk.store.get("utopia:heldChanges")!.match(SECRET) ?? [];
  on(b); b.disk.store.delete("utopia:crdt"); b.hold.keepBack(load(), content);
  expect(disk()).toEqual([]);
  const [g] = b.hold.heldGroups(), texts = () => b.hold.lookInside(g!.id).filter((x) => String(x.value).match(SECRET)).length;
  expect([texts(), b.hold.lookInside(g!.id).some((x) => x.value === undefined)]).toEqual([0, true]);
  const keys = new Map(b.disk.keys), was = b.disk.store.get("utopia:crdt"); b.disk.keys.clear(); // the Keychain doesn't answer: a sealed text must not go in as if it were the text
  expect(() => b.hold.takeHeld(b.hold.heldGroups()[0]!.id, (x) => on(b).nearTake(x))).toThrow("doesn't have its key");
  expect([b.disk.store.get("utopia:crdt"), b.hold.heldGroups().length]).toEqual([was, 1]);
  keys.forEach((v, k) => b.disk.keys.set(k, v));
  await b.lock.unlock("notes", "notes");
  expect(texts()).toBeGreaterThan(0);
  b.hold.takeHeld(g!.id, (x) => on(b).nearTake(x)); await new Promise((r) => setTimeout(r, 5));
  expect([await asked(b), b.hold.heldGroups()]).toEqual([[["SECRETA", "SECRETB"]], []]);
});
it("held changes that lay readable from before the lock was turned on are sealed after the next round", async () => {
  cloud.files.clear(); last = undefined;
  const code = `held before ${n} river stone`, a = await phone("a", code), b = await phone("b", code), { load } = await import("@utopia/runtime/session/crdt"), held = () => a.disk.store.get("utopia:heldChanges");
  on(a).install(app); on(a).save("notes", { items: [{ id: "one", text: "start" }] } as never); pass(1000); await sync(a, b, a);
  await type(b, "SECRETB"); const content = JSON.parse(JSON.stringify((on(b).nearWire() as { crdt: unknown }).crdt)) as unknown;
  on(a); a.hold.keepBack(load(), content);
  expect(held()).toMatch(SECRET);
  await on(a).setLock("notes", true); await sync(a);
  expect(held()).not.toMatch(SECRET);
  await a.lock.unlock("notes", "notes");
  expect(a.hold.lookInside(a.hold.heldGroups()[0]!.id).some((x) => x.value === "SECRETB")).toBe(true);
});
it("switching a sealed folder to readable files uncovers no question, also not for a moment and not one 2.8.9 wrote", async () => {
  const { a, b } = await twoWithAQuestion();
  asBefore(cloud.files, JSON.parse(JSON.stringify((await opened(a)).nearWire())) as never);
  for (const d of [a, b]) { d.disk.store.delete("utopia:storePlain"); d.disk.store.set("utopia:storeMode:mem", "plain"); }
  const { homeStore } = await import("@utopia/sync/sealed"), { openFolder } = await import("@utopia/sync/store");
  await homeStore(await openFolder(false), on(a).vaultCode()); // sealed as 2.8.9 did it, the rows in it readable
  expect([cloud.files.get("utopia.crdt.json")!.startsWith("utopia-sealed-1:"), lying()]).toEqual([true, []]);
  for (const d of [a, b]) d.disk.store.set("utopia:storePlain", "1");
  const seen: string[] = [], set = cloud.files.set.bind(cloud.files);
  cloud.files.set = (k, t) => { if (t.match(SECRET)) seen.push(k); return set(k, t); };
  try { await sync(a, b); } finally { cloud.files.set = set; }
  expect([seen, cloud.files.get("utopia.crdt.json")!.startsWith("{"), await asked(b)]).toEqual([[], true, [["SECRETA", "SECRETB"]]]);
});
it("two devices that each turned the lock on, with nothing new: no file is written again, also once the app is removed", async () => {
  cloud.files.clear(); last = undefined;
  const code = `two locks ${n} river stone`, all = [await phone("a", code), await phone("b", code), await phone("c", code)], [a, b] = all as [Phone, Phone, Phone];
  on(a).install(app); on(a).save("notes", { items: [{ id: "one", text: "start" }] } as never); pass(1000); await sync(...all, a);
  await type(a, "SECRETA"); await type(b, "SECRETB");
  on(a); await on(a).setLock("notes", true); on(b); await on(b).setLock("notes", true); pass(1000);
  const quiet = async () => { await sync(...all, ...all); const was = new Map(cloud.files); await sync(...all, ...[...all].reverse(), ...all); return [...cloud.files].filter(([f, t]) => was.get(f) !== t).map(([f]) => f); };
  expect([await quiet(), lying()]).toEqual([[], []]);
  await opened(a); on(a).remove("notes"); pass(1000);
  expect([await quiet(), lying()]).toEqual([[], []]);
});
