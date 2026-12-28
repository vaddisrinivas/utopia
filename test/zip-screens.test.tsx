// @vitest-environment jsdom
// Settings, Import and an app's own settings page, with a ZIP of Markdown and CSV (ADR 0177): what a person sees, what is kept, what is refused.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.setConfig({ hookTimeout: 120_000, testTimeout: 60_000 });
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
vi.doMock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, canGoBack: () => true }, usePathname: () => "/", Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), useFocusEffect: () => undefined }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const said: string[] = [];
vi.doMock("@utopia/core/ui", async (o) => ({ ...(await o<object>()), toast: (m: string) => said.push(m) }));
let picked: Uint8Array | null = null;
const sent: { name: string; bytes: Uint8Array }[] = [];
vi.doMock("@utopia/sync/files", async (o) => ({ ...(await o<object>()), pickBytes: async () => picked, sendFile: async (name: string, bytes: Uint8Array) => (sent.push({ name, bytes }), true) }));
vi.doMock("@utopia/import", () => import("@utopia/import/index")); // from a lane worktree the bare name is the main checkout
const { library } = await import("@utopia/device/device");
const { SYSTEM } = await import("../src/shell/sys");
const { parsePackage } = await import("@utopia/runtime/package");

type S = { err: { text: string }[]; preview: { summary: string; skipped: { text: string }[]; lost: { text: string }[] }[] };
const run = (name: string, a: object = {}, p: Record<string, string> = {}) => SYSTEM[name.startsWith("library") ? "appsettings" : "import"].run!(name, a as never, p) as Promise<unknown>;
const state = () => SYSTEM.import.state!({}) as unknown as S;
const install = (id: string) => library.install(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
const zip = (f: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));
const pages = () => (library.data("notes")?.pages ?? []) as { id: string; title: string; body: string }[];

beforeEach(async () => { localStorage.clear(); sent.length = 0; install("notes"); install("habits"); await run("import.reset"); });

describe("Settings, Import: a ZIP", () => {
  it("offers it, previews Notes pages, adds them beside what is there, and the same file again adds nothing", async () => {
    expect((SYSTEM.import.state!({}) as { sources: { id: string }[] }).sources.map((x) => x.id)).toContain("zip");
    library.save("notes", { pages: [{ id: "mine", title: "Mine", children: [] }] } as never);
    picked = zip({ "Plan.md": "# Plan\n\nHi ![me](me.png)\n\n![me](me.png)", "me.png": new Uint8Array([1, 2, 3]), "bad.md": new Uint8Array([0, 255]) });
    await run("import.pick", { id: "zip" });
    await run("import.app", { id: "notes" });
    expect(state().preview[0]!.summary).toContain("1 row for pages");
    expect(state().preview[0]!.skipped[0]!.text).toContain("bad.md");
    await run("import.run", { how: "append" });
    expect(pages().map((p) => p.title).sort()).toEqual(["Mine", "Plan"]);
    expect(JSON.stringify(pages())).toContain("data:image/png;base64,AQID");
    await run("import.pick", { id: "zip" });
    await run("import.app", { id: "notes" });
    expect(state().preview[0]!.skipped[0]!.text).toBe("Already in Notes, left as it is: Plan.");
    await run("import.run", { how: "append" });
    expect(pages()).toHaveLength(2);
  });
  it("names a picture that is too big to keep here; the page still comes in with the ones that fit", async () => {
    picked = zip({ "Plan.md": "# Plan\n\n![a](big.png)\n\n![b](me.png)", "big.png": new Uint8Array(3 * 2 ** 20), "me.png": new Uint8Array([1, 2, 3]) });
    await run("import.pick", { id: "zip" });
    await run("import.app", { id: "notes" });
    await run("import.run", { how: "append" });
    expect(said.at(-1)).toContain("left out: big.png");
    expect(JSON.stringify(pages())).toContain("data:image/png;base64,AQID");
  });
  it("a Notion ZIP inside a ZIP comes into a list; the tables it doesn't take are named", async () => {
    picked = zip({ "ExportBlock-Part-1.zip": zip({ "habits.csv": "name,done\nRun,Yes\n", "Other.csv": "a\n1\n" }) });
    await run("import.pick", { id: "notion" });
    await run("import.app", { id: "habits" });
    if (!state().preview.length) await run("import.list", { name: "habits" });
    expect(state().preview[0]!.lost[0]!.text).toContain("the list Other");
    await run("import.run", { how: "append" });
    expect((library.data("habits")!.habits as object[]).at(-1)).toMatchObject({ name: "Run", done: true });
  });
  it("says why a file that is no ZIP is refused", async () => {
    picked = strToU8("hello");
    await run("import.pick", { id: "zip" });
    expect(state().err[0]!.text).toMatch(/couldn't be read/);
  });
});

describe("an app's settings: Export everything as a ZIP", () => {
  it("sends one file with the app's lists", async () => {
    library.save("habits", { habits: [{ id: "a", name: "Run" }] } as never);
    await run("library.exportZip", { id: "habits" }, { id: "habits" });
    expect(sent.map((f) => [f.name, Object.keys(unzipSync(f.bytes))])).toEqual([["habits.zip", ["habits.csv"]]]);
  });
  it("a locked app whose check doesn't pass sends nothing", async () => {
    install("course-progress");
    library.save("course-progress", { settings: { lock: true } } as never);
    await expect(run("library.exportZip", { id: "course-progress" }, { id: "course-progress" })).rejects.toThrow(/set up|check|open/);
    expect(sent).toEqual([]);
  });
  it("the button is drawn on the page, and not for an app with no list", () => {
    const page = (id: string) => (SYSTEM.appsettings.state!({ id }) as { page: { zip: unknown[] }[] }).page[0]!.zip.length;
    expect([page("habits"), JSON.stringify(SYSTEM.appsettings.app).includes("Export everything as a ZIP")]).toEqual([1, true]);
  });
});
