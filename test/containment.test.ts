// Failure containment (2.5, "forever Utopia"): when the AI, a tool pack, a connector, the relay or Nostr is down, every local app still opens and runs, its data
// is readable and exportable, and a backup restores. Each failure ends in a plain message, never a crash, a blank screen or a lost value.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error tsx-only script path
import { runCases } from "../scripts/devkit.mts";
import { callConnector, type Connector } from "@utopia/runtime/connector";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void secrets.set(n, v) }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => null }));
const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() } });
const { library } = await import("@utopia/device/device");
const { assistant, languageModel } = await import("@utopia/ai/agent");
const { backupText, makeBackup, parseBackup, restoreBackup } = await import("@utopia/device/backup");

const load = (f: string): UtopiaPackage => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const MINE = { habits: [{ id: "a", name: "Keep" }, { id: "b", name: "Run" }] };
beforeEach(() => { ls.clear(); secrets.clear(); library.install(load("habits"), ""); library.save("habits", MINE); library.install(load("my-day"), ""); });

/** What must hold whatever is down: the apps are there, run their own cases, and the data reads back and exports. */
async function stillWorks() {
  expect(library.all().map((p) => p.utopia.id).sort()).toEqual(["habits", "my-day"]);
  expect(library.data("habits")).toEqual(MINE);
  for (const f of ["habits", "my-day"]) expect((await runCases(load(f) as never)).failed, `${f} runs its own cases`).toBe(false);
  const text = backupText();
  expect(JSON.parse(text).data.habits).toEqual(MINE);
  expect(() => parseBackup(text)).not.toThrow();
}
const plain = (e: unknown) => { expect(e).toBeInstanceOf(Error); const m = (e as Error).message; expect(m.length, "a message a person can read").toBeGreaterThan(8); expect(m).not.toMatch(/undefined|\[object|NaN/); return m; };

describe("no AI configured", () => {
  it("the assistant says there is none (null), and every app still runs with its data", async () => {
    expect(languageModel()).toBeNull();
    expect(assistant()).toBeNull();
    await stillWorks();
  });
});

describe("the AI provider is down", () => {
  it("the assistant's request fails with a message, the apps and their data are untouched", async () => {
    const { MockLanguageModelV4 } = await import("ai/test");
    const down = new MockLanguageModelV4({ modelId: "down", doGenerate: (async () => { throw new Error("The AI provider can't be reached (503)"); }) as never, doStream: (async () => { throw new Error("The AI provider can't be reached (503)"); }) as never });
    const err = await assistant({ model: down as never })!.generate({ prompt: "add a habit" }).then(() => null, (e: unknown) => e);
    expect(plain(err)).toMatch(/AI provider/);
    await stillWorks();
  });
});

describe("a tool pack fails to load", () => {
  const fetchAs = (f: (u: string) => Promise<Response>) => { vi.stubGlobal("fetch", f); vi.resetModules(); vi.doMock("@utopia/runtime/toolcatalog.json", () => ({ default: { key: "00".repeat(32), fam: { "x.hello": "fam1" } } })); };
  const tools = async () => { const m = await import("@utopia/runtime/toolload"); m.setToolBase("https://site.test"); return m; };
  it("offline the first time: a message that says to connect once, and the apps run", async () => {
    fetchAs(async () => { throw new TypeError("offline"); });
    const m = await tools();
    expect(plain(await m.loadFamily("fam1").then(() => null, (e: unknown) => e))).toMatch(/Couldn't get the tools/);
    vi.unstubAllGlobals();
    await stillWorks();
  });
  it("a corrupt index (not JSON, or unsigned) is refused with a message, never run", async () => {
    for (const body of ["<html>oops</html>", "{}", '{"at":1,"families":{}}', "\u0000\u0001"]) {
      fetchAs(async () => new Response(body));
      const m = await tools();
      const err = await m.loadFamily("fam1").then(() => null, (e: unknown) => e);
      expect(err, `the index ${JSON.stringify(body)} is refused`).toBeInstanceOf(Error);
      expect((err as Error).message.length).toBeGreaterThan(0);
    }
    vi.unstubAllGlobals();
    await stillWorks();
  });
});

describe("a connector errors", () => {
  const c: Connector = { id: "shelf", name: "Shelf", base: "https://api.shelf.example/v2", auth: { type: "header", name: "X-Key" }, ops: { me: { path: "/me" } } };
  it("a server error and a network failure each give a message that names the connector or the cause; the apps keep running", async () => {
    const e500 = await callConnector(c, "me", {}, { token: "t" }, (async () => new Response('{"error":"boom"}', { status: 500 })) as never).then(() => null, (e: unknown) => e);
    expect(plain(e500)).toMatch(/Shelf said 500/);
    const eNet = await callConnector(c, "me", {}, { token: "t" }, (async () => { throw new TypeError("Failed to fetch"); }) as never).then(() => null, (e: unknown) => e);
    plain(eNet);
    const eBad = await callConnector(c, "me", {}, { token: "t" }, (async () => new Response("<<not json>>", { status: 200 })) as never).then(() => "ok", (e: unknown) => e);
    if (eBad !== "ok") plain(eBad);
    await stillWorks();
  });
});

describe("the relay is unreachable and Nostr is down", () => {
  it("sync fails with a message, nothing local changes, data is readable and exportable", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    const before = JSON.stringify(library.snapshot());
    library.setSync({ relay: "http://127.0.0.1:9", code: "containment-code-0001" });
    plain(await library.sync().then(() => null, (e: unknown) => e));
    expect(JSON.stringify(library.snapshot()), "after a failed sync").toBe(before);
    vi.unstubAllGlobals();
    await stillWorks();
  });
  it("Nostr with no relay answering: reads and writes say so in words (never a silent success or an empty space), and the apps run (a fake pool: no network)", async () => {
    const { nostrIo } = await import("@utopia/sync/nostr");
    const down = { ensureRelay: async () => { throw new Error("connection failed"); }, publish: () => [Promise.reject(new Error("connection failed")), Promise.reject(new Error("connection failed"))] };
    const io = nostrIo("nostr", { id: "space", key: new Uint8Array(32).fill(3) }, down as never);
    expect(plain(await io.get().then(() => null, (e: unknown) => e))).toMatch(/none answered/); // nobody there is not "nothing there"
    expect(plain(await io.put(0, "00ff").then(() => null, (e: unknown) => e))).toMatch(/none answered/);
    await stillWorks();
  });
});

describe("a backup restores with everything else down", () => {
  it("replace brings back what was removed and lost, with no network and no AI", async () => {
    const saved = JSON.parse(backupText());
    library.remove("habits");
    library.save("my-day", { tasks: [] });
    expect(library.get("habits")).toBeNull();
    restoreBackup(parseBackup(JSON.stringify(saved)), "replace");
    expect(library.data("habits")).toEqual(MINE);
    expect(makeBackup().data).toEqual(saved.data);
    await stillWorks();
  });
  it("a sealed backup restores with the sync code, and with another code says so in words", async () => {
    library.setSync({ relay: "http://relay.test", code: "containment-code-0001" });
    const sealed = backupText(true);
    expect(sealed).not.toContain("Keep");
    expect(() => parseBackup(sealed)).not.toThrow();
    library.setSync({ relay: "http://relay.test", code: "another-code-entirely-02" });
    expect(plain((() => { try { parseBackup(sealed); return null; } catch (e) { return e; } })())).toMatch(/another sync code/);
  });
  it("a damaged backup is refused in words and changes nothing", () => {
    const before = JSON.stringify(library.snapshot());
    const none = "That isn't a Utopia backup", cut = "This backup file is damaged or cut short";
    const bad: [string, string][] = [["", none], ["{", cut], ["[]", none], ['{"utopia":"backup","v":1}', none], ['{"utopia":"backup","v":99,"apps":{}}', "This backup was made by a newer Utopia"], [backupText().slice(0, 200), cut]];
    for (const [text, why] of bad) expect(() => parseBackup(text), JSON.stringify(text).slice(0, 40)).toThrow(why);
    expect(JSON.stringify(library.snapshot())).toBe(before);
  });
});
