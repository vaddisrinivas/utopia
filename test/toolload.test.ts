// The tool loader's contract (src/utopia/toolload.ts): signed family scripts are fetched on first use, checked, kept for offline, and run; anything else is refused.
// The tools themselves are tested on the `tools` branch (test/tools*.test.ts there).
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/curves/utils.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keygen, sign } from "../src/utopia/sign";

const good = keygen(), other = keygen();

const code = `(globalThis.__utopiaTools ??= {}).fam1 = { ids: ["x.hello"], run: async (id, form) => ({ ok: true, files: [], text: "hello " + form.name }) };`;
const hex = (s: string) => bytesToHex(sha256(new TextEncoder().encode(s)));
const pack = (secret: string, body = code, sha = hex(code), at = 1) => ({ "/toolpack/index.json": JSON.stringify(sign({ name: "t", at, families: { fam1: { file: "fam1.js", sha256: sha, size: body.length, ids: ["x.hello"] } } }, secret)), "/toolpack/fam1.js": body });
let files: Record<string, string>, online: boolean;
const io = { read: async () => new Uint8Array(), write: async () => "" };

beforeEach(async () => {
  vi.resetModules();
  vi.doMock("../packages/tools/catalog.json", () => ({ default: { key: good.key, fam: { "x.hello": "fam1", "x.other": "fam2" } } }));
  delete (globalThis as { __utopiaTools?: unknown }).__utopiaTools;
  online = true;
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v) });
  vi.stubGlobal("fetch", async (u: string) => {
    const f = files[new URL(u).pathname.replace(/^.*(\/toolpack\/.*)$/, "$1")];
    if (!online) throw new TypeError("offline");
    return f === undefined ? new Response("", { status: 404 }) : new Response(f);
  });
});
afterEach(() => vi.unstubAllGlobals());
const load = async () => { const m = await import("../src/utopia/toolload"); m.setToolBase("https://site.test"); return m; };

describe("tool loader", () => {
  it("fetches a signed family, checks it, and runs the tool", async () => {
    files = pack(good.secret);
    const { runRemote } = await load();
    expect(await runRemote("x.hello", { name: "you" }, io)).toMatchObject({ ok: true, text: "hello you" });
  });
  it("refuses an index signed by another publisher", async () => {
    files = pack(other.secret);
    const { runRemote } = await load();
    await expect(runRemote("x.hello", {}, io)).rejects.toThrow(/publisher/);
    expect((globalThis as { __utopiaTools?: unknown }).__utopiaTools).toBeUndefined();
  });
  it("refuses an unsigned or altered index", async () => {
    const p = pack(good.secret), idx = JSON.parse(p["/toolpack/index.json"]);
    idx.families.fam1.sha256 = hex("evil");
    files = { ...p, "/toolpack/index.json": JSON.stringify(idx) };
    await expect((await load()).runRemote("x.hello", {}, io)).rejects.toThrow(/publisher/);
    files = { ...p, "/toolpack/index.json": JSON.stringify({ ...JSON.parse(p["/toolpack/index.json"]), signature: undefined }) };
    vi.resetModules();
    await expect((await load()).runRemote("x.hello", {}, io)).rejects.toThrow(/publisher/);
  });
  it("refuses a script that is not the one the index signed", async () => {
    files = pack(good.secret, code + "/* tampered */", hex(code));
    await expect((await load()).runRemote("x.hello", {}, io)).rejects.toThrow(/signature/);
    expect((globalThis as { __utopiaTools?: unknown }).__utopiaTools).toBeUndefined();
  });
  it("keeps the index for offline and says so when a first download can't happen", async () => {
    files = pack(good.secret);
    const m = await load();
    await m.runRemote("x.hello", { name: "a" }, io);
    online = false;
    expect((await m.toolIndex()).families.fam1.file).toBe("fam1.js"); // from the kept copy
    expect(await m.runRemote("x.hello", { name: "b" }, io)).toMatchObject({ text: "hello b" }); // already running
    vi.resetModules(); // a new session with nothing kept
    await expect((await load()).loadFamily("fam1")).rejects.toThrow(/first time you use them/);
  });
  it("refuses an older index once a newer one was seen, even when validly signed", async () => {
    files = pack(good.secret, code, hex(code), 5);
    expect((await (await load()).toolIndex(true)).at).toBe(5);
    files = pack(good.secret, code, hex(code), 3);
    vi.resetModules();
    await expect((await load()).toolIndex(true)).rejects.toThrow(/older than ones this device already has/);
  });
  it("an unknown tool is null, not an error", async () => {
    files = pack(good.secret);
    const m = await load();
    expect(m.runRemote("no.such.tool", {}, io)).toBeNull();
    expect(m.familyOf("no.such.tool")).toBeUndefined();
  });
});
