// ATTACK4: rounds of a share that bring nothing yet (asked in by an invitation; leaving while the owner still has 2.8.7). What is typed meanwhile stays, goes up once, and leaving ends. Set-up from share287.test.ts.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { library287 } from "../support/library287";
import * as v287 from "../fixtures/v287/sync.mjs";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: any) => o.ios ?? o.default }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-linking", "expo-location", "expo-media-library/legacy", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo-notifications", () => ({ setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }), getLastNotificationResponse: () => null, getAllScheduledNotificationsAsync: async () => [], cancelScheduledNotificationAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canDismiss: () => false } }));

type Dev = { disk: Map<string, string>; keys: Map<string, string>; lib: any };
let cur: Dev;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async () => "" };
let folderOn = false;
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => (folderOn ? folder : null) }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: () => () => undefined }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.disk.get(k) ?? null, setItem: (k: string, v: string) => void cur.disk.set(k, String(v)), removeItem: (k: string) => void cur.disk.delete(k), key: (i: number) => [...cur.disk.keys()][i] ?? null, get length() { return cur.disk.size; } } });

let old: Awaited<ReturnType<typeof library287>>, relay = "", server: { close(): void } | undefined, now: any;
const boot: Dev = { disk: new Map(), keys: new Map(), lib: null };
beforeAll(async () => {
  cur = boot;
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-287-"));
  process.env.RELAY_RATE = "100000";
  const { relay: r } = await import("../../scripts/relay.mts" as string);
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  (r as unknown as import("node:http").Server).keepAliveTimeout = 0;
  server = r;
  old = await library287("a", "b");
  now = { ...(await import("@utopia/device/device")), ...(await import("@utopia/device/shareDoor")), rounds: await import("@utopia/device/shareRounds"), move: await import("@utopia/device/shareMove"), applock: await import("@utopia/sync/applock"), backup: await import("@utopia/device/backup") };
  for (const l of [...old.libs, now]) l.library.syncSoon = () => undefined;
}, 120_000);
afterAll(() => { server?.close(); old?.done(); });

const on = (d: Dev) => { cur = d; d.lib.applock.relock(); return d.lib.library; };
const rows = (d: Dev) => ((on(d).data("habits")?.habits ?? []) as { id: string }[]).map((r) => r.id).sort();
const put = (d: Dev, ...ids: string[]) => void on(d).save("habits", { habits: ids.map((id) => ({ id, name: id })) });
const go = async (d: Dev) => { on(d); if (d.lib === now) await now.rounds.everyShare(); else await d.lib.library.syncShared("habits").catch(() => undefined); };

/** Asha shares an app on 2.8.7; Ben may edit; each has edits that were never sent. */
async function start() {
  const dev = (lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib }), [A, B] = old.libs.map(dev) as [Dev, Dev];
  on(A).install((await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  put(A, "one", "two", "three");
  await on(A).share("habits", relay, "Asha"); const text = v287.shared.shareText(on(A).shareOf("habits"));
  await on(B).join(text, "Ben"); const m = on(B).shareOf("habits").me;
  await go(A); await on(A).admit("habits", m, "editor"); await go(B); await go(B);
  expect(rows(B)).toEqual(["one", "three", "two"]);
  put(A, "one", "two", "three", "a unsent"); put(B, "one", "three", "b unsent"); // Ben also deleted "two"
  return { A, B, m, code: on(A).shareOf("habits").code as string };
}


vi.setConfig({ testTimeout: 120_000 });
const say = (...x: unknown[]) => void process.stderr.write(`SAID ${x.map(String).join(" ")}\n`);
const APP = "habits", all = (d: Dev) => ((on(d).data(APP)?.habits ?? []) as { id: string }[]).map((r) => r.id);
const type = (d: Dev, id: string) => { const l = on(d); l.save(APP, { ...l.data(APP), habits: [...((l.data(APP)?.habits ?? []) as object[]), { id, name: id }] }); };
const told = (d: Dev) => on(d).inbox().map((x: { title: string; body?: string }) => `${x.title} ${x.body ?? ""}`).join(" | ");
const file = async () => (await import("@utopia/runtime/package")).parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const twice = (d: Dev) => all(d).filter((x, i, a) => a.indexOf(x) !== i);

const where = (d: Dev, w: string) => { const l = on(d); return `${w}: ${[["the app", l.data(APP)], ["the app put aside", l.data(`${APP}-2`)], ["History", l.history(APP)], ["Recently removed", l.trash()], ["conflicts", l.conflicts()], ["inbox", l.inbox()]].filter(([, x]) => JSON.stringify(x ?? null).includes(w)).map(([n]) => n).join(", ") || "nowhere a person can look"}; keys ${[...d.disk].filter(([, v]) => v.includes(w)).map(([k]) => k).join()}`; };
describe("asked in by an invitation, not let in yet", () => {
  // Typing is refused in words while they wait ("Waiting for the owner to let you in"), so the text at stake is what was in the person's own app from 2.8.7.
  for (const how of ["merge", "aside"] as const) for (const role of ["editor", "viewer"] as const) it(`${how}, then let in as ${role}: the person's own entries from 2.8.7 stay`, async () => {
    const [A, B] = old.libs.slice(0, 2).map((lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib })) as [Dev, Dev], OWN = "b own from 287";
    on(A).install(await file()); put(A, "one", "two"); await on(A).share(APP, relay, "Asha"); on(B).install(await file()); put(B, OWN);
    A.lib = now; B.lib = now; on(A); await now.move.moveNow(); await go(A); on(A); const { link } = await now.door.invite(APP); await on(B).join(link, "Ben", how);
    for (let i = 0; i < 3; i++) { await go(B); say(how, role, "waiting, round", i, where(B, OWN)); expect.soft(where(B, OWN), `round ${i}`).not.toContain("nowhere"); }
    if (on(B).get(APP)) { let said = "typed"; try { type(B, "typed while waiting"); } catch (e) { said = (e as Error).message; } expect.soft(said).toMatch(/Waiting for the owner/); expect.soft(all(B)).not.toContain("typed while waiting"); }
    await go(A); on(A); const m = Object.keys(now.library.shareAsks(APP))[0]!; expect(m).toBeTruthy(); await now.library.admit(APP, m, role); for (let i = 0; i < 3; i++) { await go(B); await go(A); }
    say(how, role, "let in: Ben", all(B).join(), "| Asha", all(A).join(), "|", where(B, OWN), "| told", told(B).slice(0, 300));
    expect.soft(on(B).shareOf(APP)?.role).toBe(role); expect.soft(all(B)).toEqual(expect.arrayContaining(["one", "two"])); expect.soft(where(B, OWN)).not.toContain("nowhere");
    if (role === "editor") { type(B, "typed after"); await go(B); await go(A); expect.soft(all(A)).toContain("typed after"); if (how === "merge") expect.soft(all(A)).toContain(OWN); }
    expect(twice(A)).toEqual([]); expect(twice(B)).toEqual([]);
  });
  it("gives up waiting: the person's own entries stay, and the share is gone", async () => {
    const [A, B] = old.libs.slice(0, 2).map((lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib })) as [Dev, Dev], OWN = "b own from 287";
    on(A).install(await file()); put(A, "one"); await on(A).share(APP, relay, "Asha"); on(B).install(await file()); put(B, OWN); A.lib = now; B.lib = now; on(A); await now.move.moveNow(); on(A); const { link } = await now.door.invite(APP);
    await on(B).join(link, "Ben", "merge"); await go(B); await go(B); await on(B).leave(APP); say("gave up", where(B, OWN)); expect.soft(all(B)).toContain(OWN); expect(on(B).shareOf(APP)).toBeNull();
    await go(A); await go(B); await go(A); expect(all(A)).toEqual(["one"]); expect(on(B).shareOf(APP)).toBeNull(); expect(twice(B)).toEqual([]);
  });
});

describe("leaving while the owner still has 2.8.7", () => {
  for (const rounds of [0, 1, 3]) it(`after ${rounds} rounds on this version: the words from 2.8.7 and from today stay, and the share is over`, async () => {
    const { A, B } = await start(); B.lib = now; const words = ["b unsent"]; // Ben also deleted "two" and never sent it
    for (let i = 0; i < rounds; i++) { type(B, `today ${i}`); words.push(`today ${i}`); await go(B); expect.soft(all(B), `round ${i}`).toEqual(expect.arrayContaining(words)); }
    type(B, "just before leaving"); words.push("just before leaving"); const said = await on(B).leave(APP).then(() => "left", (e: Error) => e.message); say(rounds, "leaving says", said, "| Ben", all(B).join(), "| share", !!on(B).shareOf(APP), "| told", told(B).slice(0, 200));
    for (const w of words) say("  after leaving,", where(B, w));
    expect.soft(said).toBe("left"); expect.soft(on(B).shareOf(APP)).toBeNull(); expect.soft(all(B)).toEqual(expect.arrayContaining(words)); expect.soft(all(B)).not.toContain("two");
    for (let i = 0; i < 2; i++) { await go(A); await go(B); } A.lib = now; on(A); await now.move.moveNow(); for (let i = 0; i < 3; i++) { await go(A); await go(B); } // Asha updates later
    say("  later: Ben", all(B).join(), "| Asha", all(A).join()); expect.soft(on(B).shareOf(APP)).toBeNull(); expect.soft(all(B).filter((x) => words.includes(x)).sort()).toEqual([...words].sort()); expect.soft(all(A)).toEqual(expect.arrayContaining(["a unsent", "one", "three"])); expect(twice(B)).toEqual([]); expect(twice(A)).toEqual([]);
  });
});

describe("control: the same leaving without any update", () => {
  it("both on 2.8.7: what is on Ben's device after leaving", async () => {
    const { B } = await start(); type(B, "just before leaving"); const words = ["b unsent", "just before leaving"]; const said = await on(B).leave(APP).then(() => "left", (e: Error) => e.message); for (const w of words) say("on 2.8.7, after leaving,", where(B, w));
    expect.soft(said).toBe("left"); expect.soft(on(B).shareOf(APP)).toBeNull(); expect.soft(all(B)).not.toContain("two"); expect(all(B)).toEqual(expect.arrayContaining(words));
  });
});

describe("asked in, and content comes in past the refusal to type", () => {
  const waiting = async () => {
    const [A, B] = old.libs.slice(0, 2).map((lib: any): Dev => ({ disk: new Map(), keys: new Map(), lib })) as [Dev, Dev];
    on(A).install(await file()); put(A, "one", "two"); await on(A).share(APP, relay, "Asha"); on(B).install(await file()); put(B, "b own from 287"); A.lib = now; B.lib = now; on(A); await now.move.moveNow(); await go(A); on(A); const { link } = await now.door.invite(APP);
    await on(B).join(link, "Ben", "merge"); await go(B); return { A, B };
  };
  const letIn = async (A: Dev, B: Dev) => { await go(A); on(A); const m = Object.keys(now.library.shareAsks(APP))[0]!; await now.library.admit(APP, m, "editor"); for (let i = 0; i < 3; i++) { await go(B); await go(A); } };
  for (const how of ["merge", "replace"] as const) it(`a backup brought back while waiting (${how}) stays through the next rounds and being let in`, async () => {
    const { A, B } = await waiting(); on(B); const { backupText, parseBackup, restoreBackup } = await import("@utopia/device/backup"), W = "from the backup"; const b = JSON.parse(backupText()); b.data[APP] = { ...b.data[APP], habits: [...(b.data[APP]?.habits ?? []), { id: W, name: W }] };
    const said = await (async () => restoreBackup(parseBackup(JSON.stringify(b)), how))().then(() => "restored", (e: Error) => e.message); say("backup while waiting", how, said, where(B, W), "| share", JSON.stringify({ ask: !!on(B).shareOf(APP)?.ask })); const came = all(B).includes(W);
    for (let i = 0; i < 2; i++) { await go(B); say("  round", i, where(B, W)); if (came) expect.soft(all(B), `round ${i}`).toContain(W); }
    if (!on(B).shareOf(APP)) return; await letIn(A, B); say("  let in", where(B, W), "| Asha", all(A).join()); if (came) expect.soft(all(B)).toContain(W); expect(twice(B)).toEqual([]);
  });
  it("what the person types on their own second device, which isn't in the share, stays through the rounds", async () => {
    const { A, B } = await waiting(), T: Dev = { disk: new Map(), keys: new Map(), lib: now }, W = "typed on the tablet"; const own = async (d: Dev) => { on(d); await now.library.syncRelay(); };
    on(B).setSync({ relay, code: "own-devices-of-ben" }); await own(B); on(T).setSync({ relay, code: "own-devices-of-ben" }); await own(T); await own(B); await own(T); const got = !!on(T).get(APP); say("tablet has the app", got, all(T).join()); if (!got) return;
    let typed = "typed"; try { type(T, W); } catch (e) { typed = (e as Error).message; } say("typing on the tablet", typed); if (typed !== "typed") return;
    await own(T); await own(B); const came = all(B).includes(W); say("phone after its own sync", where(B, W)); for (let i = 0; i < 2; i++) { await go(B); say("  round", i, where(B, W)); if (came) expect.soft(all(B), `round ${i}`).toContain(W); }
    await own(B); await own(T); say("  tablet", where(T, W)); expect.soft(all(T)).toContain(W); await letIn(A, B); await own(B); await own(T); say("  let in: phone", where(B, W), "| tablet", where(T, W), "| Asha", all(A).join()); expect.soft(where(B, W) + where(T, W)).not.toMatch(/nowhere.*nowhere/s); expect(all(T)).toContain(W);
  });
});
