// @no-shell
// The tool loader's contract (packages/runtime/toolload.ts): signed family scripts are fetched on first use, checked, kept for offline, and run; anything else is refused.
// The tools themselves are tested on the `tools` branch (test/tools*.test.ts there).
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/curves/utils.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cosign, keygen, sign } from "@utopia/spec/sign";

const good = keygen(), other = keygen();

const code = `(globalThis.__utopiaTools ??= {}).fam1 = { ids: ["x.hello"], run: async (id, form) => ({ ok: true, files: [], text: "hello " + form.name }) };`;
const hex = (s: string) => bytesToHex(sha256(new TextEncoder().encode(s)));
const pack = (secret: string, body = code, sha = hex(code), at = 1) => ({ "/toolpack/index.json": JSON.stringify(sign({ name: "t", at, families: { fam1: { file: "fam1.js", sha256: sha, size: body.length, ids: ["x.hello"] } } }, secret)), "/toolpack/fam1.js": body });
let files: Record<string, string>, online: boolean;
const io = { read: async () => new Uint8Array(), write: async () => "" };

beforeEach(async () => {
  vi.resetModules();
  vi.doMock("@utopia/runtime/toolcatalog.json", () => ({ default: { key: good.key, fam: { "x.hello": "fam1", "x.other": "fam2" } } }));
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
const load = async () => { const m = await import("@utopia/runtime/toolload"); m.setToolBase("https://site.test"); return m; };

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
  it("on a page with a content policy the script tag carries the checked hash, so the browser can't run other bytes", async () => {
    files = pack(good.secret);
    const tags: Record<string, unknown>[] = [];
    vi.stubGlobal("document", {
      querySelector: (q: string) => (q.includes("Content-Security-Policy") ? {} : null),
      createElement: () => ({}),
      head: { append: (el: { onload(): void }) => { tags.push(el); new Function(code)(); el.onload(); } },
    });
    expect(await (await load()).runRemote("x.hello", { name: "web" }, io)).toMatchObject({ ok: true, text: "hello web" });
    expect(tags).toHaveLength(1);
    expect(tags[0]).toMatchObject({ src: "https://site.test/toolpack/fam1.js", integrity: `sha256-${Buffer.from(sha256(new TextEncoder().encode(code))).toString("base64")}`, crossOrigin: "anonymous" });
  });
  it("an unknown tool is null, not an error", async () => {
    files = pack(good.secret);
    const m = await load();
    expect(m.runRemote("no.such.tool", {}, io)).toBeNull();
    expect(m.familyOf("no.such.tool")).toBeUndefined();
  });
});

describe("kill switch, minimum version, second signer, mirrors, preload", () => {
  const second = keygen();
  const idxOf = (secret: string, extra: object = {}, at = 1) => sign({ name: "t", at, families: { fam1: { file: "fam1.js", sha256: hex(code), size: code.length, ids: ["x.hello"] } }, ...extra }, secret);
  const put = (idx: object) => (files = { "/toolpack/index.json": JSON.stringify(idx), "/toolpack/fam1.js": code });

  it("a signed deny entry switches off one tool, a family, or a catalog app", async () => {
    put(idxOf(good.secret, { deny: { tools: ["x.hello"], catalog: ["bad-app"] } }));
    const m = await load();
    await expect(m.runRemote("x.hello", {}, io)).rejects.toThrow(/switched off/);
    expect([...(await m.catalogDenied().catch(() => new Set()))]).toEqual([]); // no tool host registered here: nothing to ask
    expect(m.denied("catalog", "bad-app")).toBe(true);
    vi.resetModules();
    put(idxOf(good.secret, { deny: { families: ["fam1"] } }, 2));
    await expect((await load()).loadFamily("fam1")).rejects.toThrow(/switched off/);
  });
  it("the Windows and Linux app, whose tools came with it, asks the site what was withdrawn since", async () => {
    vi.stubGlobal("utopiaDesktop", {});
    const own = pack(good.secret, code, hex(code), 5), site = (secret: string, at: number, deny?: object) => JSON.stringify(sign({ name: "t", at, families: {}, ...(deny ? { deny } : {}) }, secret));
    let hosted: string | undefined;
    vi.stubGlobal("fetch", async (u: string) => {
      const at = new URL(u), f = at.host === "site.test" ? own[at.pathname as keyof typeof own] : hosted;
      if (f === undefined) throw new TypeError("offline");
      return new Response(f);
    });
    const { toolIndex, denied, runRemote } = await load();
    const off = async (now?: string) => { hosted = now; await toolIndex(); return denied("tools", "x.hello"); };
    expect(await off()).toBe(false); // offline: the app's own
    expect(await off(site(other.secret, 9, { tools: ["x.hello"] }))).toBe(false); // not the publisher's
    expect(await off(site(good.secret, 4, { tools: ["x.hello"] }))).toBe(false); // older than the app's own
    expect(await off(site(good.secret, 9, { tools: ["x.hello"] }))).toBe(true);
    expect(await off(site(good.secret, 8))).toBe(true); // an older list doesn't bring it back
    expect(await off()).toBe(true); // nor does going offline
    await expect(runRemote("x.hello", {}, io)).rejects.toThrow(/switched off/);
    expect(await off(site(good.secret, 10))).toBe(false); // the publisher's newer list does
    expect(await runRemote("x.hello", { name: "b" }, io)).toMatchObject({ text: "hello b" }); // the app's own tool still runs
  });
  it("a deny list cannot be added by anyone but the publisher", async () => {
    put({ ...idxOf(good.secret), deny: { tools: ["x.hello"] } }); // changed after signing
    await expect((await load()).runRemote("x.hello", {}, io)).rejects.toThrow(/publisher/);
  });
  it("refuses an index that wants a newer app", async () => {
    put(idxOf(good.secret, { minApp: "999.0.0" }));
    await expect((await load()).toolIndex()).rejects.toThrow(/999\.0\.0 or newer/);
    put(idxOf(good.secret, { minApp: "0.0.1" }));
    vi.resetModules();
    expect((await (await load()).toolIndex()).minApp).toBe("0.0.1");
  });
  it("compares versions by number, not text", async () => {
    const { older } = await load();
    expect([older("2.2.0", "2.10.0"), older("2.10.0", "2.2.0"), older("2.2.0", "2.2.0"), older("2.2", "2.2.1")]).toEqual([true, false, false, true]);
  });
  it("with a second signer required, one signature is not enough", async () => {
    vi.doMock("@utopia/runtime/toolcatalog.json", () => ({ default: { key: good.key, keys: [second.key], need: 2, fam: { "x.hello": "fam1" } } }));
    put(idxOf(good.secret));
    await expect((await load()).toolIndex()).rejects.toThrow(/publisher/);
    put(cosign(idxOf(good.secret), second.secret));
    vi.resetModules();
    expect((await (await load()).toolIndex()).at).toBe(1);
    put(cosign(idxOf(good.secret), good.secret)); // the same signer twice counts once
    vi.resetModules();
    await expect((await load()).toolIndex()).rejects.toThrow(/publisher/);
    put(cosign(idxOf(good.secret), other.secret)); // a stranger does not count
    vi.resetModules();
    await expect((await load()).toolIndex()).rejects.toThrow(/publisher/);
  });
  it("falls back to the next mirror when the first fails or serves wrong bytes, and says so when none can", async () => {
    vi.stubEnv("EXPO_PUBLIC_MIRRORS", "https://mirror.test");
    const real = pack(good.secret);
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u), f = url.host === "mirror.test" ? real[url.pathname as keyof typeof real] : url.pathname.endsWith(".js") ? "tampered" : real[url.pathname as keyof typeof real];
      return f === undefined ? new Response("", { status: 404 }) : new Response(f);
    });
    expect(await (await load()).runRemote("x.hello", { name: "m" }, io)).toMatchObject({ text: "hello m" });
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    vi.resetModules();
    localStorage.setItem("utopia:toolpack-at", "0");
    await expect((await load()).loadFamily("fam1")).rejects.toThrow(/first time you use them/);
    vi.unstubAllEnvs();
  });
  it("preloads every family once, only on Wi-Fi", async () => {
    files = pack(good.secret);
    const held = new Map<string, Response>();
    vi.stubGlobal("caches", { open: async () => ({ match: async (u: string) => held.get(u)?.clone(), put: async (u: string, r: Response) => void held.set(u, r), delete: async (u: string) => held.delete(u) }) });
    const m = await load();
    expect(await m.preloadTools(async () => false)).toBe(false);
    expect(await m.preloadTools(async () => true)).toBe(true);
    online = false;
    expect(await m.preloadTools(async () => true)).toBe(false); // done already
    expect((await m.checkFamily("fam1")).code).toContain("hello"); // kept: no network needed
  });
});

it("a phone app has nowhere to keep them and its tools run in a WebView with its own copy: 40 MB is not fetched and hashed while someone types their first note", async () => {
  files = pack(good.secret);
  const asked = vi.fn(globalThis.fetch);
  vi.stubGlobal("fetch", asked);
  vi.stubGlobal("caches", undefined);
  expect(await (await load()).preloadTools(async () => true)).toBe(false);
  expect(asked).not.toHaveBeenCalled();
});

describe("scripts/index-sign.mts", () => {
  it("sets policy, signs, and cosigns", async () => {
    const { execFileSync } = await import("node:child_process"), fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "idx-")), f = path.join(dir, "index.json");
    fs.writeFileSync(f, JSON.stringify({ name: "t", at: 1, families: {} }));
    fs.writeFileSync(path.join(dir, "a"), good.secret);
    fs.writeFileSync(path.join(dir, "b"), other.secret);
    const run = (k: string, ...a: string[]) => execFileSync("npx", ["tsx", "scripts/index-sign.mts", f, ...a], { env: { ...process.env, UTOPIA_KEY: path.join(dir, k) } });
    run("a", "--min-app", "9.0.0", "--deny-tool", "x.hello");
    const { signers } = await import("@utopia/spec/sign");
    let idx = JSON.parse(fs.readFileSync(f, "utf8"));
    expect(idx).toMatchObject({ minApp: "9.0.0", deny: { tools: ["x.hello"] } });
    expect(signers(idx)).toEqual([good.key]);
    run("b", "--cosign");
    idx = JSON.parse(fs.readFileSync(f, "utf8"));
    expect(signers(idx).sort()).toEqual([good.key, other.key].sort());
    run("a", "--allow-all");
    idx = JSON.parse(fs.readFileSync(f, "utf8"));
    expect([idx.deny, signers(idx)]).toEqual([undefined, [good.key]]); // a policy edit drops the cosignature
  }, 60000);
});
