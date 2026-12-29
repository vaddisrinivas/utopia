// An app reaches no file but its own, on every native op and tool that takes a path (a phone's files, in memory).
import { beforeEach, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";

const fs = vi.hoisted(() => new Map<string, string>());
const auto = vi.hoisted(() => () => new Proxy({} as Record<string, unknown>, { get: (t, k) => (typeof k !== "string" || k === "then" ? undefined : (t[k] ??= vi.fn(async () => undefined))) }));
const { pick, shared, ocr } = vi.hoisted(() => ({ pick: vi.fn(), shared: vi.fn(async () => undefined), ocr: vi.fn(async () => ["words"]) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default }, AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-file-system", () => ({ Paths: { document: "file:///docs", cache: "file:///cache" }, File: class {
  uri: string;
  constructor(...p: string[]) { this.uri = p.join("/"); }
  get exists() { return fs.has(this.uri); }
  get size() { return this.uri.includes("big") ? 26 * 2 ** 20 : fs.get(this.uri)?.length ?? null; }
  text = async () => fs.get(this.uri);
  bytes = async () => { if (!fs.has(this.uri)) throw new Error("no file"); return new TextEncoder().encode(fs.get(this.uri)); };
  create = () => undefined;
  write = (b: Uint8Array) => void fs.set(this.uri, new TextDecoder().decode(b));
  delete = () => void fs.delete(this.uri);
  digest = async () => "0123456789abcdef0123";
  copy = async (to: { uri: string }) => void fs.set(to.uri, fs.get(this.uri)!);
} }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: pick }));
vi.mock("expo-sharing", () => ({ shareAsync: shared }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: (n: string) => (n === "ExpoTextExtractor" ? { isSupported: true, extractTextFromImage: ocr } : null) }));
for (const m of ["expo-audio", "expo-battery", "expo-brightness", "expo-device", "expo-keep-awake", "expo-localization", "expo-media-library", "expo-network", "expo-print", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-constants", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-speech"]) vi.doMock(m, () => auto());
const saved = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k), key: (i: number) => [...saved.keys()][i] ?? null, get length() { return saved.size; } });
vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f));

const { native } = await import("@utopia/native/device");
await import("@utopia/native/mediaNative");
const { library } = await import("@utopia/device/device");
const { registerTools } = await import("@utopia/runtime/toolhost");
const app = (id: string) => ({ name: id, description: "x", utopia: { v: 1, id, icon: "x", color: "#336699", permissions: ["files"], uses: ["pdf.merge"] }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.app/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "hi" }] } }] }) as unknown as UtopiaPackage;
const DB = "file:///docs/SQLite/ExpoSQLiteStorage", HASH = "0123456789abcdef", B = `file:///docs/f-b-${HASH}.jpg`;
const read = (uri: string, id = "a") => native("tool", { id: "pdf.merge", input: { file: { uri } } }, id) as Promise<{ ok: boolean; text: string }>;
const picked = async (name: string, id = "a") => { fs.set(`file:///cache/${name}`, name); pick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: `file:///cache/${name}`, name }] }); return ((await native("pickFile", {}, id)) as { uri: string }).uri; };

beforeEach(() => {
  fs.clear(); saved.clear(); vi.clearAllMocks();
  library.install(app("a")); library.install(app("b"));
  fs.set(DB, "every app's data"); fs.set(B, "b's photo");
  registerTools({ apps: () => [], group: () => undefined, info: () => [{ id: "pdf.merge", name: "m", in: [] }], run: async (_id, form, io) => {
    const text = new TextDecoder().decode(await io.read((form.file as { uri: string }).uri));
    return { ok: true, text, files: [{ name: "o", mime: "", size: 1, uri: await io.write({ name: "x/../SQLite/ExpoSQLiteStorage", mime: "", data: new TextEncoder().encode("out") }) }] };
  } });
});

const ODD = [DB, "file:///docs/../docs/SQLite/ExpoSQLiteStorage", "file:///docs/f%2F..%2FSQLite%2FExpoSQLiteStorage", `${DB}#/x.jpg`, `file:/docs/SQLite/ExpoSQLiteStorage`, " file:///docs/SQLite/ExpoSQLiteStorage", "/data/user/0/app/files/SQLite/ExpoSQLiteStorage", "file:///cache/utopia-backup.json", B];
it("a tool reads what the app picked, and neither the library nor another app's file", async () => {
  expect(await read(await picked("mine.pdf"))).toMatchObject({ ok: true, text: "mine.pdf" });
  for (const uri of ODD) expect(await read(uri), uri).toMatchObject({ ok: false, text: expect.stringContaining("isn't this app's") });
  library.save("a", { x: DB }); // saying it in its own data doesn't make it the app's
  expect((await read(DB)).ok).toBe(false);
});
it("a tool's output stays in the folder it is written to, and is the app's", async () => {
  const out = (await read(await picked("mine.pdf")) as unknown as { files: { uri: string }[] }).files[0].uri;
  expect(fs.get(DB)).toBe("every app's data");
  expect((await read(out)).ok).toBe(true);
  expect((await read(out, "b")).ok).toBe(false);
});
it("every other op that takes a path refuses them too", async () => {
  for (const uri of ODD) for (const [kind, args] of [["ocr", uri], ["ocr", { uri }], ["play", uri], ["loop", { queue: [{ uri }] }], ["savePhoto", { uri }], ["thumbnail", uri], ["shareFile", { files: [{ uri, name: "x" }] }], ["media.trim", { src: uri, from: 0, to: 1 }], ["docOpen", { uri }], ["transcribe", { uri }], ["visionAsk", { uri }], ["contactsImport", { uri }], ["notify", { title: "x", image: uri }]] as const)
    await expect(native(kind, args, "a"), `${kind} ${uri}`).rejects.toThrow("isn't this app's");
  expect([ocr.mock.calls, shared.mock.calls]).toEqual([[], []]);
  expect(await native("ocr", await picked("p.jpg"), "a")).toBe("words");
});
it("a path written another way is the same file", async () => {
  for (const uri of ["//private/var/mobile/x/SQLite/ExpoSQLiteStorage", "/private//var/mobile/x/SQLite/db", "/private/./var/mobile/x/db", "/usr/../private/var/mobile/x/db", "/private/%76ar/mobile/x/db", "/private%2Fvar/mobile/x/db", "/proc/self/root/data/user/0/app/db"]) {
    fs.set(uri, "every app's data");
    expect(await read(uri), uri).toMatchObject({ ok: false, text: expect.stringContaining("isn't this app's") });
    await expect(native("ocr", { uri }, "a"), uri).rejects.toThrow("isn't this app's");
  }
});
it("a page made to print loads no pictures but the app's own and its hosts'", async () => {
  const Print = await import("expo-print"), out = async (id: string, args: object) => { await native("print", args, id); return (vi.mocked(Print.printAsync).mock.lastCall![0] as { html: string }).html; };
  library.install({ ...app("h"), utopia: { ...app("h").utopia, hosts: ["pics.example"] } } as UtopiaPackage);
  const none = await out("a", { html: "<p>Hi</p><META http-equiv='refresh' content='0;url=https://other.example/'>", title: "<meta x>" }), own = await out("h", { html: "<img src=https://pics.example/a.png>" });
  expect(none.indexOf("default-src 'none'; img-src data: blob: file: ;")).toBeGreaterThan(0);
  expect(none.match(/<meta/gi)).toHaveLength(1);
  expect(none.indexOf("<meta")).toBeLessThan(none.indexOf("<body"));
  expect(own).toContain("img-src data: blob: file: https://pics.example https://*.pics.example;");
});
it("dropFile deletes the app's own file and nothing else", async () => {
  for (const uri of ODD) expect(await native("dropFile", uri, "a"), uri).toBe(false);
  expect([fs.has(DB), fs.has(B)]).toEqual([true, true]);
  const big = await picked("big.mp4"), others = await picked("big2.mp4", "b");
  expect(big).toMatch(/\/file-a-\d+\.mp4$/);
  expect([await native("dropFile", others, "a"), fs.has(others)]).toEqual([false, true]);
  expect([await native("dropFile", big, "a"), fs.has(big)]).toEqual([true, false]);
});
it("a file from before names carried the app: read by the app whose data names it, deleted only when no other app's does", async () => {
  const old = "file:///docs/file-1766400000000.mp4", tool = "file:///docs/mjgh2k1a-sum.pdf";
  fs.set(old, "film"); fs.set(tool, "sum");
  expect((await read(old)).ok).toBe(false);
  library.save("b", { film: old });
  expect([(await read(old, "b")).ok, (await read(old, "a")).ok]).toEqual([true, false]);
  expect([await native("dropFile", old, "a"), fs.has(old)]).toEqual([false, true]);
  library.save("b", { film: "" });
  expect([await native("dropFile", old, "b"), fs.has(old), await native("dropFile", tool, "b")]).toEqual([true, false, true]);
});
it("a copied app's photos keep the old name and still open", async () => {
  library.save("a", { photo: B });
  expect(await read(B)).toMatchObject({ ok: true, text: "b's photo" });
});
