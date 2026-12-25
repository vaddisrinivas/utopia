// Media with device keys: real sync rounds over a loopback relay, and what 2.8.7 left there (test/fixtures/v287).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { answer, approve, confirm, contentKeys, matchFor, requests, revoke, round, type Keep, type State } from "@utopia/sync/devicekeys";
import { blobKey, fetchBlob } from "@utopia/sync/blobs";
import { sum, type Store } from "@utopia/sync/folder";
import { codeMaster, keySpace, newCode, space } from "@utopia/runtime/session/sync";
import { blobs as oldBlobs } from "./fixtures/v287/sync.mjs";

const mem = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } });
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));

const online = new Map<string, Uint8Array>(), held = new Map<string, Uint8Array>();
const home = { name: "t", list: async () => [...online.keys()], readBytes: async (n: string) => online.get(n) ?? null, writeBytes: async (n: string, b: Uint8Array) => void online.set(n, b), remove: async (n: string) => void online.delete(n) } as unknown as Store;
vi.mock("@utopia/device/mediaStore", async (orig) => ({ ...(await orig<object>()), blobHome: async () => home, namedOwn: () => new Set(held.keys()), kept: { get: async (n: string) => (held.has(n) ? { bytes: held.get(n)! } : null) }, sweep: async (n: string[]) => n }));
const { library } = await import("@utopia/device/device");
const { rooms, turnOn } = await import("@utopia/sync/devicesync");
const { secret, setSecret } = await import("@utopia/net/secrets");

let relay = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-mm-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

const media = (i: number) => { const b = new Uint8Array([i, 2, 3]), n = `f-app-${sum(b)}.png`; held.set(n, b); return n; };
const device = (): Keep & { st: State | null } => ({ st: null, get() { return this.st; }, set(s) { this.st = s; } });
const opens = async (keys: Uint8Array[], n: string) => (await Promise.all(keys.map((k) => fetchBlob(home, blobKey(k), n).catch(() => null)))).some(Boolean);
/** Everything a device holding this state can try: the code, and each content key it ever had. */
const couldTry = (code: string, st: State | null) => [space(code).key, keySpace(codeMaster(code)), ...contentKeys(st, code).map((k) => keySpace(k))];

describe("media and device keys", () => {
  it("old media stays readable, new media opens for every current device and not for a removed one", async () => {
    const code = newCode();
    library.setSync({ relay, code });
    const before = media(1);
    await library.syncRelay();
    expect(await opens([space(code).key], before)).toBe(true);

    const io = rooms(relay)!;
    await turnOn({ relay, code }, "A", () => library.syncRelay());
    const A = device(), mine = () => JSON.parse(secret("devices")) as State;
    A.st = mine();
    const count = online.size;
    await library.syncRelay();
    expect(online.size).toBe(count); // a held file is not sent again under the new key

    const later = device(), gone = device();
    await round(later, code, io, "B");
    await round(gone, code, io, "C");
    for (const r of await requests(A.st!, io)) await approve(A, io, r.id);
    await round(later, code, io, "B");
    await round(gone, code, io, "C");
    for (const d of [later, gone]) confirm(d, matchFor(A.st!, d.st!.id));

    const after = media(2);
    await library.syncRelay();
    expect(await opens(couldTry(code, later.st), after)).toBe(true);
    expect(await opens([space(code).key], after)).toBe(false);
    expect(await opens(couldTry(code, gone.st), after)).toBe(true);

    A.st = mine();
    await revoke(A, io, gone.st!.id);
    setSecret("devices", JSON.stringify(A.st));
    const removed = media(3);
    await library.syncRelay();
    expect(await opens(couldTry(code, gone.st), removed)).toBe(false);
    await round(later, code, io, "B");
    expect(await opens(couldTry(code, later.st), removed)).toBe(false); // its person hasn't answered yet
    for (const q of later.st!.ask!) answer(later, q.by, true, q.outs);
    await round(later, code, io, "B");
    expect(await opens(couldTry(code, later.st), removed)).toBe(true);

    // a 2.8.7 device with keys on sent under the code's key
    const theirs = media(4);
    await oldBlobs.putBlobs(home, oldBlobs.blobKey(space(code).key), [theirs], async () => ({ bytes: held.get(theirs)! }));

    // this device, and the one that updates now: everything opens
    for (const n of [before, after, removed, theirs]) expect((await Promise.all(library.mediaKeys().map((k) => fetchBlob(home, k, n).catch(() => null)))).some(Boolean)).toBe(true);
    setSecret("devices", JSON.stringify(later.st));
    for (const n of [before, after, removed, theirs]) expect((await Promise.all(library.mediaKeys().map((k) => fetchBlob(home, k, n).catch(() => null)))).some(Boolean)).toBe(true);
  });
});
