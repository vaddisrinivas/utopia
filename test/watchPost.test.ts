// What the phone tells its watch (packages/device/watchPost.ts): each start sends the data again, what the link refused is tried again, a copy the link holds never outlives newer data
// that went in parts, and a watch that unpaired stays unpaired.
import { beforeEach, expect, it, vi } from "vitest";
import { newKey } from "@utopia/sync/devicekeys";
import { roomOf } from "@utopia/sync/live";

vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // a lock of a managed device may ship switched off
type Note = { key?: string; title: string };
const phone = vi.hoisted(() => ({ sent: [] as string[], posted: 0, takes: true, secret: "", store: new Map<string, string>(), apps: [] as unknown[], data: {} as Record<string, unknown>, notes: [] as { key?: string; title: string }[], hear: (_: { json: string }) => {}, saved: (_: string) => {} }));
vi.mock("expo", async () => ({
  ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined,
  requireOptionalNativeModule: () => ({ send: (j: string) => (phone.takes && phone.sent.push(j), phone.takes), addListener: (_: string, f: typeof phone.hear) => ((phone.hear = f), { remove: () => undefined }) }),
}));
vi.mock("@utopia/util/store", async (orig) => ({ ...(await orig<object>()), ls: () => ({ getItem: (k: string) => phone.store.get(k) ?? null, setItem: (k: string, v: string) => void phone.store.set(k, v), removeItem: (k: string) => void phone.store.delete(k) }) }));
vi.mock("@utopia/sync/applock", () => ({ copyKv: { get: (k: string) => phone.store.get(k) ?? null, set: (k: string, v: string) => void phone.store.set(k, v) } }));
vi.mock("@utopia/net/secrets", () => ({ secret: () => phone.secret, setSecret: (_: string, v: string) => void (phone.secret = v) }));
vi.mock("@utopia/sync/live", async (orig) => ({ ...(await orig<object>()), httpMail: () => ({ make: async () => undefined, post: async () => void phone.posted++, poll: () => new Promise((r) => setTimeout(() => r([]), 1000)) }) }));
vi.mock("@utopia/device/device", () => ({ library: {
  all: () => phone.apps, data: (id: string) => phone.data[id], save: (id: string, d: unknown) => void (phone.data[id] = d), onSave: (f: typeof phone.saved) => ((phone.saved = f), () => undefined), syncConfig: () => ({ relay: "https://relay.test" }), keepBoth: () => undefined, keep: () => undefined,
  inbox: () => phone.notes, note: (n: Note) => void phone.notes.push(n), dropNotes: (k: string) => void (phone.notes = phone.notes.filter((n) => n.key !== k)),
} }));

const habits = { name: "Habits", utopia: { v: 1, id: "habits", targets: { devices: ["phone", "watch"] } } }, KEY = "a".repeat(64);
const small = { habits: [{ id: "a", name: "Read" }] }, big = { habits: Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, name: `Habit number ${i} with a longer name` })) };
const letters = () => phone.sent.map((s) => JSON.parse(s)).filter((m) => m.t === "sync"), pending = () => JSON.parse(phone.store.get("utopia:watchOutbox") || "{}");
const hear = (m: object) => phone.hear({ json: JSON.stringify({ v: 1, ...m }) }), save = (d: object) => { phone.data.habits = d; phone.saved("habits"); };
let stop = () => {};
const start = async () => { vi.resetModules(); stop = (await import("../packages/device/watchPost")).startWatchMail(async () => "ok"); await vi.advanceTimersByTimeAsync(50); };

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(phone, { sent: [], posted: 0, takes: true, secret: "", apps: [habits], data: { habits: small }, notes: [] });
  phone.store.clear();
  return () => { stop(); vi.useRealTimers(); };
});

/** A letter's data, without the number it carries. */
const said = (l: { data: string }) => { const { $sent, ...data } = JSON.parse(l.data); expect($sent[1]).toBeGreaterThan(0); return data; };
it("each start sends the data again, with no edit", async () => {
  await start();
  expect(letters().map((l) => [l.app, said(l)])).toEqual([["habits", small]]);
});
it("what the link refused stays waiting and goes when the link is up", async () => {
  phone.takes = false;
  await start();
  expect(pending()).toHaveProperty("habits");
  phone.takes = true;
  await vi.advanceTimersByTimeAsync(5100);
  expect(letters()).toHaveLength(1);
  expect(pending()).toEqual({});
});
it("data grown past one letter takes the older copy off the link; small again, it is back", async () => {
  await start();
  hear({ t: "pair", pub: newKey().pub });
  await vi.advanceTimersByTimeAsync(50);
  expect(said(letters().at(-1))).toEqual(small);
  save(big);
  await vi.advanceTimersByTimeAsync(50);
  expect(letters().at(-1)).toEqual({ v: 1, t: "sync", app: "habits" });
  const n = letters().length;
  await vi.advanceTimersByTimeAsync(5000);
  expect(letters()).toHaveLength(n); // once, not each round
  save(small);
  await vi.advanceTimersByTimeAsync(50);
  expect(said(letters().at(-1))).toEqual(small);
});
it("a watch that unpaired: nothing goes through the relay any more, and the link no longer offers the pairing", async () => {
  await start();
  hear({ t: "pair", pub: newKey().pub });
  await vi.advanceTimersByTimeAsync(50);
  const p = JSON.parse(phone.secret), room = roomOf(`watch:${p.mac}`);
  hear({ t: "unpair", room: KEY.slice(32) }); // a late one, for an older pairing
  expect(phone.secret).not.toBe("");
  hear({ t: "unpair", room });
  await vi.advanceTimersByTimeAsync(3000);
  expect(phone.secret).toBe("");
  expect(phone.sent.map((s) => JSON.parse(s)).filter((m) => m.t === "mailbox").at(-1)).toEqual({ v: 1, t: "mailbox" });
  const n = phone.posted;
  save({ habits: [] });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(phone.posted).toBe(n);
});
it("each start says which pairing the phone holds, in a letter of its own: none on a phone that took another's place", async () => {
  const held = () => phone.sent.map((s) => JSON.parse(s)).filter((m) => m.t === "paired").map((m) => m.room);
  phone.takes = false;
  await start();
  phone.takes = true;
  await vi.advanceTimersByTimeAsync(11_000);
  expect(held()).toEqual([""]); // told once, as soon as the link takes it
  hear({ t: "pair", pub: newKey().pub });
  const room = roomOf(`watch:${JSON.parse(phone.secret).mac}`);
  expect(held()).toEqual(["", room]);
  stop(); phone.sent = [];
  await start();
  expect(held()).toEqual([room]);
  hear({ t: "unpair", room });
  await vi.advanceTimersByTimeAsync(6000);
  expect(held()).toEqual([room, ""]);
});
it("says once that data has not reached the watch, and only to someone whose watch was ever heard", async () => {
  phone.data.habits = big; // no relay: it can't go
  await start();
  save(big);
  await vi.advanceTimersByTimeAsync(50);
  expect(phone.notes).toEqual([]);
  hear({ t: "ask", id: "1", do: "say", text: "hi" });
  for (let i = 0; i < 3; i++) { save(big); await vi.advanceTimersByTimeAsync(50); }
  expect(phone.notes.map((n) => n.title)).toEqual(["Not synced to your watch yet"]);
});
it("data from the watch for an app that is not carried here is written down, not taken in silence", async () => {
  phone.apps = [];
  await start();
  hear({ t: "sync", app: "habits", data: "{}" });
  expect(phone.store.get("utopia:log") ?? [...phone.store.values()].join()).toContain("habits");
});
it("nothing of an app with a lock goes to the watch, also while the app is open; without the lock it goes again", async () => {
  await start();
  const { setShutCheck } = await import("@utopia/runtime/shut");
  let locked = true;
  setShutCheck(() => false, () => locked); // it has a lock, and it is open
  const n = letters().length;
  save({ habits: [{ id: "a", name: "Private" }] });
  await vi.advanceTimersByTimeAsync(5100);
  expect(letters()).toHaveLength(n);
  expect(phone.sent.join()).not.toContain("Private");
  locked = false;
  save({ habits: [{ id: "a", name: "Read again" }] });
  await vi.advanceTimersByTimeAsync(50);
  expect(said(letters().at(-1))).toEqual({ habits: [{ id: "a", name: "Read again" }] });
});
it("a locked phone sends its watch nothing of its apps, and goes on once it is opened", async () => {
  phone.store.set("utopia:held", JSON.stringify({ by: "Asha", at: 1, ws: "shop" }));
  await start();
  hear({ t: "pair", pub: newKey().pub });
  save(small);
  await vi.advanceTimersByTimeAsync(5000);
  expect(phone.sent.map((s) => JSON.parse(s).t).filter((t) => t === "sync" || t === "app")).toEqual([]);
  expect(phone.posted).toBe(0);
  phone.store.delete("utopia:held");
  save(small);
  await vi.advanceTimersByTimeAsync(50);
  expect(said(letters().at(-1))).toEqual(small);
});
it("Android: letters that together are more than the link holds are refused, as the native end refuses them from 2.8.12 on. An iPhone's end counts itself", async () => {
  const { Platform } = await import("react-native"), was = Platform.OS;
  const { linkSend } = await import("../packages/device/watchLink"), letter = (t: string, n: number) => JSON.stringify({ v: 1, t, text: "é".repeat(n) }); // two bytes each
  try {
    (Platform as { OS: string }).OS = "android";
    expect(linkSend(letter("glance", 20_000))).toBe(true);
    expect(linkSend(letter("done", 30_000))).toBe(false);
    expect(linkSend(letter("glance", 1000))).toBe(true); // a type's last letter takes the place of the one before
    expect(linkSend(letter("done", 30_000))).toBe(true);
    expect(phone.sent).toHaveLength(3);
    phone.takes = false;
    expect(linkSend(letter("glance", 40_000))).toBe(false);
    expect(linkSend(letter("glance", 10_000))).toBe(false);
    phone.takes = true;
    expect(linkSend(letter("other", 10_000))).toBe(true); // what was refused isn't counted
    (Platform as { OS: string }).OS = "ios";
    expect(linkSend(letter("big", 90_000))).toBe(true);
  } finally { (Platform as { OS: string }).OS = was; }
});
it("a pairing, an answer and the end of a pairing that the link refused go when it takes letters again: once, and only the newest of each", async () => {
  await start();
  const mail = () => phone.sent.map((s) => JSON.parse(s)).filter((m) => m.t === "mailbox");
  phone.takes = false;
  hear({ t: "pair", pub: newKey().pub });
  hear({ t: "pair", pub: newKey().pub });
  await vi.advanceTimersByTimeAsync(50);
  expect(mail()).toEqual([]);
  phone.takes = true;
  await vi.advanceTimersByTimeAsync(12_000);
  const p = JSON.parse(phone.secret), room = roomOf(`watch:${p.mac}`);
  expect(mail()).toEqual([expect.objectContaining({ room })]);
  phone.takes = false;
  hear({ t: "unpair", room });
  await vi.advanceTimersByTimeAsync(50);
  phone.takes = true;
  await vi.advanceTimersByTimeAsync(12_000);
  expect(mail().slice(1)).toEqual([{ v: 1, t: "mailbox" }]);
  const { watchAsks } = await import("../packages/device/watchLink"), { watchDone } = await import("../packages/device/watch"), off = watchAsks(async () => "Counted");
  phone.takes = false;
  hear({ t: "ask", id: "a1", do: "say", text: "count one" });
  await vi.advanceTimersByTimeAsync(50);
  phone.takes = true;
  await vi.advanceTimersByTimeAsync(12_000); off();
  expect(phone.sent.filter((s) => s === watchDone("a1", "Counted"))).toHaveLength(1);
});
