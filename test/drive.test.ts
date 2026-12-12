import { driveStore, storeIo } from "../src/utopia/drive";
import * as crdt from "../src/utopia/crdt";
import { open, space } from "../src/utopia/sync";
import { syncOnce } from "./folderRound";
import { type Snapshot } from "../src/utopia/folder";
import { syncFolder } from "./folderRound";

/** Google Drive v3 in memory, as `fetch`: the calls driveStore makes, with drive.file's view (this app's files only). */
type F = { id: string; name: string; mimeType: string; parents: string[]; trashed: boolean; body: string; bin?: boolean };
const DIR = "application/vnd.google-apps.folder";
const drive = (files: F[] = []) => {
  const calls: string[] = [], fail = { when: (_m: string, _p: string) => false };
  let n = 0;
  const clause = (c: string): ((f: F) => boolean) => {
    let m: RegExpMatchArray | null;
    if ((m = c.match(/^name = '([^']*)'$/))) return (f) => f.name === m![1];
    if ((m = c.match(/^mimeType (!?=) '([^']*)'$/))) return (f) => (f.mimeType === m![2]) === (m![1] === "=");
    if (c === "trashed = false") return (f) => !f.trashed;
    if ((m = c.match(/^'([^']+)' in parents$/))) return (f) => f.parents.includes(m![1]);
    throw new Error(`fake Drive can't read: ${c}`);
  };
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    const u = new URL(String(url)), method = init.method ?? "GET", id = u.pathname.match(/\/files\/([^/]+)$/)?.[1];
    const bin = init.body instanceof Blob, body = bin ? Buffer.from(await (init.body as Blob).arrayBuffer()).toString("latin1") : String(init.body ?? ""); // a media upload: bytes as latin1
    calls.push(`${method} ${u.pathname.replace(/\/files\/[^/]+$/, "/files/:id")}${u.searchParams.has("q") ? ` ${u.searchParams.get("q")}` : ""}`);
    if ((init.headers as Record<string, string>)?.authorization !== "Bearer tok") return new Response(null, { status: 401 });
    if (fail.when(method, u.pathname)) return new Response("{}", { status: 500 });
    const file = id && files.find((f) => f.id === id);
    if (id && !file) return new Response("{}", { status: 404 });
    if (method === "GET" && file) return u.searchParams.get("alt") === "media" ? new Response(file.bin ? Buffer.from(file.body, "latin1") : file.body) : Response.json({ id: file.id, name: file.name });
    if (method === "GET") {
      const tests = u.searchParams.get("q")!.split(" and ").map(clause), from = Number(u.searchParams.get("pageToken") ?? 0);
      const hits = files.filter((f) => tests.every((t) => t(f))), page = hits.slice(from, from + 2); // tiny pages, so paging is exercised
      return Response.json({ files: page.map((f) => ({ id: f.id, name: f.name })), ...(from + 2 < hits.length && { nextPageToken: String(from + 2) }) });
    }
    if (u.pathname.startsWith("/upload/")) {
      expect(u.searchParams.get("uploadType")).toBe("multipart");
      const b = String((init.headers as Record<string, string>)["content-type"]).match(/boundary=(.+)$/)![1];
      const parts = body.split(`--${b}`).slice(1, 3), [meta, media] = parts.map((p) => p.slice(p.indexOf("\r\n\r\n") + 4, -2));
      const mimeType = parts[1].match(/content-type: ([^\r]+)/)![1]; // Drive takes the media part's type
      if (file) return Object.assign(file, { body: media, bin, mimeType }), Response.json({ id: file.id });
      const f = { id: `f${++n}`, mimeType, trashed: false, ...JSON.parse(meta), body: media, bin };
      return files.push(f), Response.json({ id: f.id });
    }
    if (method === "POST") {
      const f = { id: `d${++n}`, parents: ["root"], trashed: false, body: "", ...JSON.parse(body) };
      return files.push(f), Response.json({ id: f.id });
    }
    if (method === "PATCH" && file) return Object.assign(file, JSON.parse(body)), Response.json({ id: file.id });
    return new Response(null, { status: 400 });
  };
  return { files, calls, fail, fetch };
};
const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } }) as unknown as Snapshot["apps"][string];
const snap = (ids: string[], data: Snapshot["data"] = {}): Snapshot => ({ order: ids, apps: Object.fromEntries(ids.map((i) => [i, app(i)])), data, grants: {} });
let g: ReturnType<typeof drive>;
beforeEach(() => vi.stubGlobal("fetch", (g = drive()).fetch));
afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));
const folders = () => g.files.filter((f) => f.mimeType === DIR);

describe("Google Drive folder", () => {
  it("makes one Utopia folder and reuses it: by id within a session, by name from a new one", async () => {
    const memo = {};
    await driveStore("tok", memo).write("a.json", "1");
    await driveStore("tok", memo).write("b.json", "2");
    expect(folders()).toHaveLength(1);
    const lookups = () => g.calls.filter((c) => c.includes("name = 'Utopia'")).length;
    expect(g.calls.filter((c) => c === "POST /drive/v3/files")).toHaveLength(1);
    expect(lookups()).toBe(1); // the second round knew the id
    await driveStore("tok").write("c.json", "3"); // another device: no memo, finds it by name
    expect(folders()).toHaveLength(1);
    expect(lookups()).toBe(2);
    expect(g.files.filter((f) => f.mimeType !== DIR).every((f) => f.parents[0] === folders()[0].id)).toBe(true);
  });

  it("round trip: write, list, read, update, trash; ignores folders, trashed files and files outside", async () => {
    const s = driveStore("tok");
    await s.write("notes.utopia.json", '{"a":1}\n');
    const dir = folders()[0].id;
    g.files.push({ id: "x1", name: "sub", mimeType: DIR, parents: [dir], trashed: false, body: "" }, { id: "x2", name: "old.json", mimeType: "application/json", parents: [dir], trashed: true, body: "" }, { id: "x3", name: "elsewhere.json", mimeType: "application/json", parents: ["root"], trashed: false, body: "" });
    for (const i of [1, 2, 3, 4]) await s.write(`n${i}.json`, `"${i}"`);
    const t = driveStore("tok");
    expect((await t.list()).sort()).toEqual(["n1.json", "n2.json", "n3.json", "n4.json", "notes.utopia.json"]); // three pages of two
    expect(await t.read("notes.utopia.json")).toBe('{"a":1}\n');
    expect(await t.read("missing.json")).toBeNull();
    await t.write("notes.utopia.json", '{"a":"é ✓"}\n');
    expect(await s.read("notes.utopia.json")).toBe('{"a":"é ✓"}\n');
    expect(await t.url("n1.json")).toMatch(/^blob:/);
    await t.remove("n1.json");
    expect(g.files.find((f) => f.name === "n1.json")?.trashed).toBe(true); // in Drive's trash, not deleted
    expect(await driveStore("tok").list()).not.toContain("n1.json");
    g.files.splice(g.files.findIndex((f) => f.name === "n2.json"), 1); // gone between the listing and the read
    expect(await t.read("n2.json")).toBeNull();
  });

  it("media files go up and come down as the same bytes, with their type", async () => {
    const all = Uint8Array.from({ length: 512 }, (_, i) => i % 256), s = driveStore("tok");
    await s.writeBytes("f-audio-loop-0123456789abcdef.mp3", all, "audio/mpeg");
    expect(g.files.find((f) => f.name === "f-audio-loop-0123456789abcdef.mp3")).toMatchObject({ mimeType: "audio/mpeg", parents: [folders()[0].id] });
    expect(await driveStore("tok").readBytes("f-audio-loop-0123456789abcdef.mp3")).toEqual(all);
    await s.writeBytes("f-audio-loop-0123456789abcdef.mp3", all.slice(0, 3), "audio/mpeg"); // the same name: an update, not a copy
    expect(await driveStore("tok").readBytes("f-audio-loop-0123456789abcdef.mp3")).toEqual(all.slice(0, 3));
    expect(g.files.filter((f) => f.name.startsWith("f-"))).toHaveLength(1);
    expect(await s.readBytes("f-x-0000000000000000.mp3")).toBeNull();
  });

  it("two devices that made the same file at once: every device uses the oldest", async () => {
    await driveStore("tok").write("utopia.json", "old");
    g.files.push({ ...g.files.find((f) => f.name === "utopia.json")!, id: "late", body: "late" });
    const s = driveStore("tok");
    expect(await s.list()).toEqual(["utopia.json"]);
    expect(await s.read("utopia.json")).toBe("old");
    await s.write("utopia.json", "new");
    expect(g.files.filter((f) => f.name === "utopia.json").map((f) => f.body)).toEqual(["new", "late"]);
  });

  it("a second write of a name updates it, even from a store that never listed", async () => {
    await driveStore("tok").write("utopia.json", "1");
    await driveStore("tok").write("utopia.json", "2");
    const s = driveStore("tok");
    await s.write("utopia.json", "3");
    await s.write("utopia.json", "4");
    expect(g.files.filter((f) => f.name === "utopia.json").map((f) => f.body)).toEqual(["4"]);
  });

  it("two devices merge through it with syncFolder; files are plain JSON in the one folder", async () => {
    const a = await syncFolder(driveStore("tok"), snap(["notes"], { notes: { pages: [{ id: "1" }] } }), null);
    const b = await syncFolder(driveStore("tok"), snap(["money"], { money: { spent: [{ id: "x" }] } }), null);
    expect(Object.keys(b.apps).sort()).toEqual(["money", "notes"]);
    const a2 = await syncFolder(driveStore("tok"), a, a);
    expect(a2.data.money).toEqual({ spent: [{ id: "x" }] });
    const names = g.files.filter((f) => f.mimeType !== DIR).map((f) => f.name).sort();
    expect(names).toEqual(["money.data.json", "money.utopia.json", "notes.data.json", "notes.utopia.json", "utopia.crdt.json", "utopia.json"]); // no duplicates
    expect(JSON.parse(g.files.find((f) => f.name === "notes.data.json")!.body)).toEqual({ pages: [{ id: "1" }] });
    expect(g.files.some((f) => f.body.includes("tok"))).toBe(false); // the token never lands in the folder
  });

  it("a failed upload throws, and the round stops before the index", async () => {
    g.fail.when = (m, p) => m === "POST" && p.startsWith("/upload/") && !g.files.some((f) => f.name === "x");
    await expect(driveStore("tok").write("x", "1")).rejects.toThrow("Google Drive said 500");
    await expect(syncFolder(driveStore("tok"), snap(["notes"]), null)).rejects.toThrow("Google Drive said 500");
    expect(g.files.some((f) => f.name === "utopia.json")).toBe(false);
    g.fail.when = (m, p) => m === "PATCH" && p.startsWith("/upload/"); // an update that fails throws too
    await driveStore("tok").write("y.json", "1");
    await expect(driveStore("tok").write("y.json", "2")).rejects.toThrow("Google Drive said 500");
  });

  it("an expired or wrong token throws instead of reading as an empty folder", async () => {
    await expect(driveStore("old").list()).rejects.toThrow("Google Drive said 401");
    await expect(syncFolder(driveStore("old"), snap(["notes"]), null)).rejects.toThrow("401");
  });

  it("sign-in (Google's script faked): token in memory only, renewed without a window once, then on a tap", async () => {
    const local = new Map<string, string>(), asks: { client_id: string; scope: string; prompt: string }[] = [];
    let answer: (c: { callback: (r: object) => void; error_callback: (e: object) => void }) => void = (c) => c.callback({ access_token: "tok", expires_in: 3599 });
    vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) });
    vi.stubGlobal("document", { createElement: () => ({ remove() {} }), head: { appendChild: (s: { src: string; onload: () => void }) => (expect(s.src).toBe("https://accounts.google.com/gsi/client"), s.onload()) } });
    vi.stubGlobal("google", { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (c: (typeof asks)[0] & Parameters<typeof answer>[0]) => ({ requestAccessToken: () => (asks.push({ client_id: c.client_id, scope: c.scope, prompt: c.prompt }), answer(c)) }) } } });
    const { connectDrive, openDrive, driveOn, forgetDrive } = await import("../src/utopia/drive");
    local.set("utopia:folderBase", "{}");
    await connectDrive("cid");
    expect(asks).toEqual([{ client_id: "cid", scope: "https://www.googleapis.com/auth/drive.file", prompt: "" }]);
    expect([driveOn(), local.get("utopia:folderName"), local.has("utopia:folderBase")]).toEqual([true, "Google Drive", false]); // a new folder starts with no base
    await syncFolder((await openDrive())!, snap(["notes"]), null);
    expect(asks).toHaveLength(1); // the token is still good
    expect([...local.values(), ...g.files.map((f) => f.body)].some((v) => v.includes("tok"))).toBe(false); // never stored, never in the folder
    answer = (c) => c.callback({ access_token: "dead", expires_in: 3599 });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 56 * 60_000); // under 5 minutes left
    await openDrive(true); // a tap renews it (here: a token Drive refuses)
    await expect((await openDrive())!.list()).rejects.toThrow("401"); // ...which is then dropped
    answer = (c) => c.error_callback({ type: "popup_failed_to_open" });
    expect(await openDrive()).toBeNull(); // background: no window, skip quietly
    expect(await openDrive()).toBeNull();
    expect(asks.map((a) => a.prompt)).toEqual(["", "", "none"]); // the silent try happened once, not every round
    await expect(openDrive(true)).rejects.toThrow("blocked Google's sign-in window");
    answer = (c) => c.callback({ access_token: "tok", expires_in: 3599 });
    expect(await openDrive(true)).not.toBeNull();
    forgetDrive();
    expect([driveOn(), local.has("utopia:drive")]).toEqual([false, false]);
  });
});

describe("Your Google account: the sealed snapshot as one file in Drive's app folder", () => {
  const code = "abcd-efgh", s = space(code);
  /** A device: its own localStorage (what it last wrote) and its own view of Drive. */
  const device = () => {
    const local = new Map<string, string>(), ls = { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) };
    let base: unknown = {};
    const io = () => (vi.stubGlobal("localStorage", ls), storeIo(driveStore("tok", { folder: "appDataFolder" }), "utopia-sync.json", 0));
    return { io, round: async (mine: unknown = base) => (base = await syncOnce(io(), code, base, mine, s)) };
  };
  const inDrive = () => g.files.filter((f) => f.name === "utopia-sync.json");
  const apps = (f = inDrive()[0]) => { const j = JSON.parse(f.body), st = crdt.load(); crdt.take(st, open(s.key, j.blob, s.id, j.rev)); return Object.keys((crdt.snapshot(st) as Snapshot).apps).sort(); };

  it("round trip: one hidden file in appDataFolder, ciphertext only, read back on another device", async () => {
    const a = device();
    await a.round(snap(["notes"]));
    expect(inDrive()).toHaveLength(1);
    expect(inDrive()[0].parents).toEqual(["appDataFolder"]);
    expect(inDrive()[0].body).not.toContain("notes");
    expect(JSON.parse(inDrive()[0].body).rev).toBe(1);
    const b = device();
    expect(await b.io().get()).toMatchObject({ rev: 1 });
    expect(Object.keys(((await b.round(snap(["todo"]))) as Snapshot).apps).sort()).toEqual(["notes", "todo"]);
    expect([JSON.parse(inDrive()[0].body).rev, apps()]).toEqual([2, ["notes", "todo"]]);
  });

  it("two devices writing at once: neither loses its change", async () => {
    const a = device(), b = device();
    await a.round(snap(["notes"]));
    await b.round(snap(["notes"]));
    await Promise.all([a.round(snap(["notes", "a"])), b.round(snap(["notes", "b"]))]);
    await a.round(); // a round each, as the next sync would (each device's library is what its last round left)
    await b.round();
    expect(inDrive()).toHaveLength(1);
    expect(apps()).toEqual(["a", "b", "notes"]);
  });

  it("two first devices make two files at once: the oldest wins and the other's write reads as a fork, merged with no base", async () => {
    const a = device(), b = device();
    await Promise.all([a.round(snap(["a"])), b.round(snap(["b"]))]);
    expect(inDrive()).toHaveLength(2);
    await b.round();
    await a.round();
    expect(apps()).toEqual(["a", "b"]); // the oldest file has both
  });

  it("a write overtaken at the same revision is a fork; a newer revision makes put pull again", async () => {
    const a = device(), io = a.io();
    expect(await io.put(0, "aa")).toBe(true);
    Object.assign(inDrive()[0], { body: JSON.stringify({ rev: 1, h: "other", blob: "bb" }) });
    expect(await io.get()).toEqual({ rev: 1, blob: "bb", fork: true });
    Object.assign(inDrive()[0], { body: JSON.stringify({ rev: 5, h: "x", blob: "cc" }) });
    expect(await io.put(1, "dd")).toBe(false);
  });
});

describe("one Google token for Drive, sync and the Google connectors", () => {
  it("asks for what it holds plus what's new, and reuses one token that carries them", async () => {
    const local = new Map<string, string>(), asks: string[] = [];
    vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) });
    vi.stubGlobal("document", { createElement: () => ({ remove() {} }), head: { appendChild: (x: { onload: () => void }) => x.onload() } });
    vi.stubGlobal("google", { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (c: { scope: string; callback: (r: object) => void }) => ({ requestAccessToken: () => (asks.push(c.scope), c.callback({ access_token: "tok", expires_in: 3599, scope: `${c.scope} openid` })) }) } } });
    vi.resetModules();
    const d = await import("../src/utopia/drive"), CAL = "https://www.googleapis.com/auth/calendar.events";
    await d.signInGoogle("cid");
    expect([d.googleOn(), asks]).toEqual([true, [`${d.APPDATA} ${d.SCOPE}`]]);
    expect(await d.appData()).not.toBeNull();
    expect(await d.googleAccess("cid", [CAL], "Google Calendar", true)).toBe("tok");
    expect(asks[1]).toBe(`${d.APPDATA} ${d.SCOPE} ${CAL}`); // incremental: one token for all three
    expect(await d.googleAccess("cid", [CAL], "Google Calendar")).toBe("tok");
    expect(await d.appData()).not.toBeNull();
    expect(asks).toHaveLength(2);
    expect([...local.values()].some((v) => v.includes("tok"))).toBe(false);
    await d.signOutGoogle();
    expect(d.googleOn()).toBe(false);
  });
});
