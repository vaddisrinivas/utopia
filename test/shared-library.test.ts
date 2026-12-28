// Shared apps end to end: two devices' libraries share one app through the local relay; the rest of each library stays private.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { shareText } from "@utopia/runtime/session/shared";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), TVFocusGuideView: undefined, Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// Secrets follow the device switch: a stand-in that keeps them in each device's own storage (the real web one keeps them in memory or sealed).
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("expo-router", () => ({ router: {} }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // no debounced whole-library sync firing on the wrong device

/** Each device is its own storage; `on` switches which one the library sees. */
const devices = { a: new Map<string, string>(), b: new Map<string, string>() };
let store = devices.a;
const on = (d: keyof typeof devices) => (store = devices[d]);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { workspaces } = await import("@utopia/runtime/perms");
const { SYSTEM } = await import("../src/shell/sys");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const names = () => (library.data("habits")?.habits as { name: string }[]).map((h) => h.name);

let relay = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-lib-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

describe("a shared app between two people", () => {
  it("joins, merges both ways, and a removed person keeps their copy and is told", async () => {
    on("a");
    library.install(app("habits"));
    library.save("habits", { habits: [{ id: "1", name: "Run" }] });
    const c = await library.share("habits", relay);
    on("b");
    library.install(app("notes"));
    library.save("notes", { pages: [{ id: "p", title: "private" }] });
    await library.join(shareText(c)); // b had no Habits
    expect(library.ids().sort()).toEqual(["habits", "notes"]);
    expect(names()).toEqual(["Run"]);
    expect(library.shareOf("habits")!.role).toBe("viewer"); // until the owner adds this device
    on("a");
    await library.syncShared("habits");
    const [asked] = Object.keys(library.shareAsks("habits"));
    await library.admit("habits", asked, "editor");
    on("b");
    await library.syncShared("habits");
    expect(library.shareOf("habits")!.role).toBe("editor");
    library.save("habits", { habits: [{ id: "2", name: "Read" }, { id: "1", name: "Run" }] });
    await library.syncShared("habits");
    on("a");
    await library.syncShared("habits");
    expect(names()).toEqual(["Read", "Run"]);
    expect(library.ids()).toEqual(["habits"]); // b's other apps stay b's
    expect(Object.keys(library.sharedBase("habits").members!)).toHaveLength(2);

    const b = Object.keys(library.sharedBase("habits").members!).find((m) => m !== c.me)!;
    const next = await library.removeMember("habits", [b]);
    expect(next.code).not.toBe(c.code);
    on("b");
    const bar = () => (SYSTEM.appframe.state!({ id: "habits", part: "bar" }) as unknown as { bar: { faces: unknown[]; wont: { text: string }[] }[] }).bar[0]!, said: string[] = [];
    expect(bar().faces).toHaveLength(1);
    const off = library.onChange(() => void said.push(bar().wont[0]?.text ?? "")); // what an open app shows when it is told to look again
    expect(await library.syncShared("habits")).toBe(false);
    off();
    expect(bar().faces).toEqual([]);
    expect(said.at(-1)).toBe("Habits isn't shared any more. Its owner closed the share or removed you. Your copy stays on this device.");
    expect(library.shareOf("habits")).toBeNull();
    workspaces.set({ id: "home", name: "Home", apps: ["habits"] } as never); library.setShare("ws-home", { ...c, app: "ws-home", role: "editor" } as never); // it comes back through a workspace, the note still in the inbox
    expect(bar().wont).toEqual([]);
    library.setShare("ws-home", null); expect(bar().wont).toHaveLength(1);
    expect(names()).toEqual(["Read", "Run"]);
    expect(library.inbox()[0].title).toBe("Habits isn't shared any more");
  });
});
