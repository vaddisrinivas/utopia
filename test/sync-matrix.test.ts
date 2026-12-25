// Every way to sync, with device keys off and on: each row runs real rounds between devices that each have their own copy of the app's state.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { sum, type Store } from "@utopia/sync/folder";
import { fakeRelays } from "./fakeNostr";

const net = fakeRelays(3);

const shared = vi.hoisted(() => ({ folder: null as unknown, home: null as unknown, held: new Map<string, Uint8Array>() }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.mock("@utopia/sync/store", () => ({ openFolder: async () => shared.folder }));
vi.mock("@utopia/device/mediaStore", async (orig) => ({ ...(await orig<object>()), blobHome: async () => shared.home, kept: { get: async (n: string) => (shared.held.has(n) ? { bytes: shared.held.get(n)!, type: "image/png" } : null) }, sweep: async (n: Iterable<string>) => [...n] }));

// both ways to Nostr (the library through its port, the device list through nostrRoute) end here
vi.mock("@utopia/sync/nostr", async (orig) => { const m = await orig<typeof import("@utopia/sync/nostr")>(); return { ...m, nostrIo: (_r: string, s: Parameters<typeof m.nostrIo>[1]) => m.nostrIo(net.address, s, net.pool, 0, 300) }; });

let base = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-mx-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  base = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

const memory = () => {
  const files: Record<string, string> = {}, bytes: Record<string, Uint8Array> = {};
  return { name: "mem", list: async () => [...Object.keys(files), ...Object.keys(bytes)], read: async (n: string) => files[n] ?? null, write: async (n: string, t: string) => void (files[n] = t),
    readBytes: async (n: string) => bytes[n] ?? null, writeBytes: async (n: string, b: Uint8Array) => void (bytes[n] = b), remove: async (n: string) => void (delete files[n], delete bytes[n]), url: async (n: string) => n } as unknown as Store;
};

/** A real directory on this disk. */
const disk = () => {
  const dir = mkdtempSync(join(tmpdir(), "folder-mx-")), at = (n: string) => join(dir, n), get = (n: string) => { try { return readFileSync(at(n)); } catch { return null; } };
  return { name: "disk", list: async () => readdirSync(dir), read: async (n: string) => get(n)?.toString("utf8") ?? null, write: async (n: string, t: string) => writeFileSync(at(n), t),
    readBytes: async (n: string) => { const b = get(n); return b && new Uint8Array(b); }, writeBytes: async (n: string, b: Uint8Array) => writeFileSync(at(n), b), remove: async (n: string) => rmSync(at(n), { force: true }), url: async (n: string) => at(n) } as unknown as Store;
};
/** WebDAV over real HTTP on this machine: the four verbs `davStore` uses, each folder in memory. */
const dav = createServer((req, res) => {
  const [, dir = "", name = ""] = (req.url ?? "").split("/"), key = `${dir}/${decodeURIComponent(name)}`, chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    if (req.headers.authorization !== `Basic ${Buffer.from("me:pw").toString("base64")}`) return void res.writeHead(401).end();
    if (req.method === "PROPFIND") return void res.writeHead(207).end([...davFiles.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => `<d:href>/${dir}/${encodeURIComponent(k.slice(dir.length + 1))}</d:href>`).join(""));
    if (req.method === "PUT") { davFiles.set(key, Buffer.concat(chunks)); return void res.writeHead(201).end(); }
    if (req.method === "DELETE") { davFiles.delete(key); return void res.writeHead(204).end(); }
    const got = davFiles.get(key);
    res.writeHead(got ? 200 : 404).end(got);
  });
});
dav.keepAliveTimeout = 600_000; // a loaded machine idles past 5 s between requests: a socket closed then reads as "fetch failed"
const davFiles = new Map<string, Buffer>();
let davBase = "", davDirs = 0, davStore: typeof import("@utopia/sync/folder").davStore;
beforeAll(async () => {
  await new Promise<void>((ok) => dav.listen(0, "127.0.0.1", ok));
  davBase = `http://127.0.0.1:${(dav.address() as { port: number }).port}`;
  ({ davStore } = await import("@utopia/sync/folder"));
});
afterAll(() => void dav.close());
const folders: Record<string, () => Store> = { folder: memory, "folder on disk": disk, "WebDAV folder": () => davStore(`${davBase}/f${++davDirs}`, "me", "pw") };

/** A device: its own modules and its own saved state. */
async function device(name: string) {
  const ls = new Map<string, string>(), store = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() };
  const use = () => Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
  use();
  vi.resetModules();
  const { library } = await import("@utopia/device/device"), keys = await import("@utopia/sync/devicesync"), blobs = await import("@utopia/sync/blobs"), folder = await import("@utopia/sync/folder"), sealed = await import("@utopia/sync/sealed");
  vi.spyOn(library, "syncSoon").mockImplementation(() => undefined as never); // rounds run when the test says
  return { name, use, library, keys, blobs, folder, sealed };
}
type Device = Awaited<ReturnType<typeof device>>;

const pkg = () => parsePackage(JSON.parse(readFileSync("apps/audio-loop.utopia.json", "utf8")));
const rows = [["web relay", "off"], ["web relay", "on"], ["Nostr relay", "off"], ["Nostr relay", "on"], ["folder", "off"], ["folder", "on"], ["folder on disk", "off"], ["folder on disk", "on"], ["WebDAV folder", "off"], ["WebDAV folder", "on"]] as const;

describe.each(rows)("sync by %s, device keys %s", (way, keysOn) => {
  it("sends, receives, carries media, survives a new code and (with keys) a removed device", { timeout: 300_000, retry: 0 }, async () => {
    const inFolder = way in folders;
    shared.folder = (folders[way] ?? memory)(); shared.home = memory(); shared.held.clear();
    const relay = way === "Nostr relay" ? "nostr" : base;
    let code = `matrix ${way} ${keysOn} apple river stone cloud ${Date.now()}`;
    const cfg = () => ({ relay, code });
    const run = async <T>(d: Device, f: () => T | Promise<T>) => (d.use(), await f());
    const round = (d: Device) => run(d, () => (inFolder ? d.library.syncFolder() : d.library.syncRelay()));
    const names = (d: Device) => run(d, () => ((d.library.data("audio-loop")?.sounds ?? []) as { name: string }[]).map((s) => s.name).sort());
    const add = (d: Device, n: string, uri = "x") => run(d, () => d.library.save("audio-loop", { sounds: [...((d.library.data("audio-loop")?.sounds ?? []) as object[]), { id: n, name: n, uri, times: 1, on: true }] } as never));
    /** The app's data names the file: that alone is what sends it. */
    const attach = (d: Device, n: string, file: string) => run(d, () => d.library.save("audio-loop", { sounds: (d.library.data("audio-loop")!.sounds as { name: string }[]).map((s) => (s.name === n ? { ...s, uri: `media:${file}` } : s)) } as never));
    const start = async (n: string) => { const d = await device(n); await run(d, () => d.library.setSync(cfg())); return d; };
    /** `b` joins the keys `a` turned on: asks, is approved, compares the number. */
    const enrol = async (a: Device, b: Device) => {
      const sync = () => b.library.syncRelay();
      await expect(run(b, sync)).rejects.toThrow(/approve this one/);
      await run(a, async () => { for (const r of await a.keys.asks(cfg())) await a.keys.approveDevice(cfg(), r.id); });
      await expect(run(b, sync)).rejects.toThrow(/compare the number/);
      await run(b, () => b.keys.answerMatch(cfg(), "yes", sync));
    };

    const a = await start("A"), b = await start("B");
    await run(a, () => a.library.install(pkg()));
    const media = (i: number) => { const bytes = new Uint8Array([i, 2, 3]), n = `f-audio-loop-${sum(bytes)}.png`; shared.held.set(n, bytes); return n; };
    const file = media(1);
    await add(a, "one", `media:${file}`);
    await round(a);
    let c: Device | undefined;
    if (keysOn === "on") {
      await run(a, () => a.keys.turnOn(cfg(), "A", () => a.library.syncRelay()));
      await enrol(a, b);
      c = await start("C");
      await enrol(a, c);
      await round(a);
    }
    // receive
    await round(b);
    expect(await names(b)).toEqual(["one"]);
    // send back
    await add(b, "two");
    await round(b);
    await round(a);
    expect(await names(a)).toEqual(["one", "two"]);
    // media: what A sent, B can open
    const newer = media(2);
    await attach(a, "two", newer);
    await round(a);
    await round(b);
    const opens = async (when: string) => { for (const n of [file, newer]) {
      const got = await run(b, async () => {
        if (inFolder) { const s = await b.sealed.homeStore(shared.folder as Store, b.library.vaultCode()); return s && b.folder.readFile(s, n); }
        for (const k of b.library.mediaKeys()) { const x = await b.blobs.fetchBlob(shared.home as Store, k, n).catch(() => null); if (x) return x; }
        return null;
      });
      expect(got, `${when}: media ${n === file ? "sent before" : "sent after"}`).toEqual(shared.held.get(n));
    } };
    await opens("at first");
    // a removed device: what is saved afterwards reaches the others and not it
    if (c) {
      await round(c);
      const id = await run(c, () => c!.keys.info(cfg()).me);
      if (inFolder) await run(b, () => b.library.syncRelay()); // hears of C: a folder carries no device list
      await run(a, () => a.keys.removeDevice(cfg(), id));
      await add(a, "after removal");
      await round(a);
      if (inFolder) {
        // a folder carries no device list: the new key comes from the relay, and until then the file is refused, never overwritten
        await expect(round(b)).rejects.toThrow(/sealed with another sync code/);
        await expect(run(b, () => b.library.syncRelay())).rejects.toThrow(/Sync has stopped/);
      } else await expect(round(b)).rejects.toThrow(/Sync has stopped/);
      await run(b, async () => { const [q] = b.keys.joining(cfg()).held; await b.keys.answerRemoval(cfg(), q!.id, true, q!.outs, () => b.library.syncRelay()); });
      await round(b);
      expect(await names(b)).toContain("after removal");
      await opens("a device removed");
      // the removed device can't open the folder's new copy; the relay is what tells it why
      if (inFolder) await expect(round(c)).rejects.toThrow(/sealed with another sync code/);
      await expect(run(c, () => c!.library.syncRelay())).rejects.toThrow(/was removed/);
      expect(await names(c)).not.toContain("after removal");
    }
    // a new code
    code = `${code} again`;
    for (const d of [a, b]) await run(d, () => d.library.setSync(cfg()));
    await add(a, "three");
    if (inFolder) {
      // a folder sealed with the old code is never written over: it says so, and a new code takes a new folder
      await expect(round(a)).rejects.toThrow(/sealed with another sync code/);
      shared.folder = folders[way]!();
    }
    await round(a);
    await round(b);
    expect(await names(b)).toEqual([...(c ? ["after removal"] : []), "one", "three", "two"]);
    await opens("a new code");
  });
});

describe("the runner as a device, keys off and on", () => {
  it("says there is nothing to join; then pairs, takes its ring key, and is out once removed", { timeout: 60_000 }, async () => {
    const { enable, approve, requests, revoke, matchFor } = await import("@utopia/sync/devicekeys"), { nodeJobs, pair, rooms } = await import("@utopia/runner/node");
    const box = new Map<string, string>(), store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
    let st: Parameters<Parameters<typeof enable>[0]["set"]>[0] = null;
    const mac = { get: () => st, set: (v: typeof st) => void (st = v) }, code = `matrix runner apple river stone ${Date.now()}`, io = rooms(base), log: string[] = [];
    expect(await pair(store, base, code, "Pi")).toMatch(/no device keys yet/);
    await enable(mac, code, io, "Mac");
    expect(await pair(store, base, code, "Pi")).toMatch(/^Waiting/);
    const [{ id }] = await requests(mac.get()!, io);
    await approve(mac, io, id);
    await pair(store, base, undefined, "Pi");
    expect(await pair(store, base, matchFor(mac.get()!, id), "Pi")).toMatch(/^Paired/);
    await revoke(mac, io, id);
    await nodeJobs(store, base, (l) => log.push(l), { waits: [0] }).run();
    expect(log.join()).toMatch(/not one of your devices now/);
  });
});
