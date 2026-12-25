// What arrives from outside, or outlives an app, gets no access the person didn't give it.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { shareText } from "@utopia/runtime/session/shared";
import { x25519 } from "@noble/curves/ed25519.js";
import { bytesToHex } from "@noble/curves/utils.js";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
/** A sharer whose push carries a change kept "for" another app. */
const extra = vi.hoisted(() => ({ conflicts: [] as unknown[] }));
vi.mock("@utopia/runtime/session/shared", async (orig) => {
  const real = await orig<typeof import("@utopia/runtime/session/shared")>();
  return { ...real, syncShare: async (...a: Parameters<typeof real.syncShare>) => { const p = await real.syncShare(...a); return extra.conflicts.length ? { ...p, conflicts: [...(p.conflicts ?? []), ...extra.conflicts] } : p; } };
});
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

const devices = { a: new Map<string, string>(), b: new Map<string, string>() };
let store = devices.a;
const on = (d: keyof typeof devices) => (store = devices[d]);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { receive } = await import("@utopia/device/sharing");
const { allowApp, appsFor } = await import("@utopia/runtime/connectors");
const { agree, asked, linksOn, setLinks } = await import("@utopia/runtime/runlink");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const other = () => { const p = app("habits"); return { ...p, name: "Someone else's", description: "another file on the same id" }; };

let relay = "";
let server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-consent-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, "127.0.0.1", ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
beforeEach(() => { devices.a.clear(); devices.b.clear(); extra.conflicts = []; on("a"); });

const connect = () => { library.install(app("habits")); allowApp("notion", "habits"); allowApp("notion", "workflows"); setLinks("habits", true); agree("habits", "add"); agree("habits-2", "add"); };

describe("an account or link switch does not pass to another app on the same id", () => {
  it("after the app is removed and a different file takes its id", () => {
    connect();
    library.remove("habits");
    library.install(other());
    expect(appsFor("notion")).toEqual(["workflows"]);
    expect(linksOn("habits")).toBe(false);
    expect([asked("habits", "add"), asked("habits-2", "add")]).toEqual([false, true]); // the first run by link is asked again
  });
  it("after Replace", () => {
    connect();
    receive({ pkg: other() }, { app: "replace" });
    expect(appsFor("notion")).toEqual(["workflows"]);
    expect(linksOn("habits")).toBe(false);
  });
  it("Undo of a removal keeps what the person had allowed", () => {
    connect();
    library.remove("habits");
    library.untrash(library.trash()[0].at);
    expect(appsFor("notion")).toEqual(["habits", "workflows"]);
    expect(linksOn("habits")).toBe(true);
  });
});

describe("a shared app", () => {
  it("cannot plant kept changes for another app", async () => {
    library.install(app("habits"));
    library.save("habits", { habits: [{ id: "1", name: "Run" }] });
    const c = await library.share("habits", relay);
    on("b");
    library.install(app("notes"));
    library.save("notes", { pages: [{ id: "p", title: "private" }] });
    await library.join(shareText(c));
    extra.conflicts = [{ app: "notes", path: "pages", row: "p", cell: "title", other: "not yours", keep: "private", at: 1 }];
    await library.syncShared("habits");
    expect(library.conflicts().filter((x) => x.app === "notes")).toEqual([]);
  });
});

describe("the app's own address", () => {
  it("is compared as an origin, not as a prefix", async () => {
    vi.stubGlobal("location", { origin: "https://utopia.example" });
    const { netFetch, egressLog } = await import("@utopia/net/fetch");
    const f = netFetch("t", { real: async () => new Response("") });
    for (const u of ["https://utopia.example.other.test/a", "https://utopia.example@second.test/b", "//third.test/c", "/own", "https://utopia.example/own2"]) await f(u, { method: "POST" });
    // only what leaves the device is gated and written down ("//host" has no scheme of its own: written with an empty host)
    expect(egressLog().filter((e) => e.app === "t")).toHaveLength(3);
    vi.unstubAllGlobals();
  });
});

describe("the code two devices compare before one is let in", () => {
  it("is long enough that another key can't be made to match, and starts as older versions show it", async () => {
    const { check } = await import("@utopia/sync/devicekeys");
    const pub = bytesToHex(x25519.getPublicKey(new Uint8Array(32).fill(7)));
    expect(check(pub)).toMatch(/^\d{3}-\d{3}-\d{3}-\d{3}$/);
  });
});

describe("a share whose stored copy was overwritten with something unreadable", () => {
  it("syncs again from the owner's copy", async () => {
    library.install(app("habits"));
    library.save("habits", { habits: [{ id: "1", name: "Run" }] });
    const c = await library.share("habits", relay);
    const { space, TAG3 } = { ...(await import("@utopia/runtime/session/sync")), TAG3: "75743300" };
    const at = `${relay}/s/${space(c.code).id}`, { rev } = (await (await fetch(at)).json()) as { rev: number };
    expect((await fetch(at, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob: TAG3 + "ab".repeat(64) }) })).ok).toBe(true);
    await library.syncShared("habits");
    on("b");
    await library.join(shareText(c));
    expect((library.data("habits")?.habits as { name: string }[]).map((h) => h.name)).toEqual(["Run"]);
  });
});
