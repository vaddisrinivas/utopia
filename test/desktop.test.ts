// @no-shell
// The Mac bridge from the page's side: the real shim (desktop/mac/shim.js) over a fake WebKit handler, and no bridge at all.
// The origin rule itself is native; desktop/mac/check.swift tests it in a real web view (scripts/mac.sh check).
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SHIM = readFileSync("desktop/mac/shim.js", "utf8");
const g = globalThis as Record<string, unknown>;
const load = async () => (vi.resetModules(), (await import("@utopia/sync/desktop")).desktop);

/** A page in the Mac app: WebKit's handler (postMessage returns a promise) with the shim run on top. */
function page(answer: (m: { op: string; args: object }) => unknown) {
  const postMessage = vi.fn(async (m: { op: string; args: object }) => answer(m));
  const win: Record<string, unknown> = { webkit: { messageHandlers: { utopia: { postMessage } } } };
  new Function("window", SHIM)(win);
  g.utopiaMac = win.utopiaMac;
  return { win, postMessage };
}
const app = (m: { op: string }) => (m.op === "ping" ? { version: "1.4.0", ops: ["notify", "ping"] } : `did ${m.op}`);

afterEach(() => void delete g.utopiaMac);

describe("mac()", () => {
  it("a browser or a phone: none", async () => {
    const mac = await load();
    expect(await mac()).toBeNull();
    expect(mac()).toBe(mac());
  });
  it("the shim adds one frozen global that posts { op, args }", async () => {
    const { win, postMessage } = page(app);
    expect(Object.getOwnPropertyNames(win).sort()).toEqual(["print", "utopiaMac", "webkit"]); // print replaces a real window's own
    expect(Object.getOwnPropertyDescriptor(win, "utopiaMac")).toMatchObject({ writable: false, configurable: false, enumerable: false });
    expect(Object.isFrozen(win.utopiaMac)).toBe(true);
    expect(() => ((win.utopiaMac as { call: unknown }).call = null)).toThrow(TypeError);
    expect(await (win.utopiaMac as { call(op: string, a?: object): Promise<unknown> }).call("print")).toBe("did print");
    expect(postMessage).toHaveBeenCalledWith({ op: "print", args: {}, id: expect.any(Number) });
  });
  it("window.print() asks the app to print (expo-print's web path); a refusal is quiet", async () => {
    const { win, postMessage } = page(() => Promise.reject(new Error("Nothing to print")));
    expect((win.print as () => unknown)()).toBeUndefined();
    expect(postMessage).toHaveBeenCalledWith({ op: "print", args: {}, id: expect.any(Number) });
    await new Promise((r) => setTimeout(r, 0)); // an unhandled rejection would fail the run
  });
  it("the Mac app: pings once, says which ops work, and routes calls", async () => {
    const { postMessage } = page(app);
    const mac = await load();
    const m = (await mac())!;
    expect(m).toMatchObject({ version: "1.4.0", ops: ["notify", "ping"] });
    expect([m.has("notify"), m.has("print")]).toEqual([true, false]);
    expect(await mac()).toBe(m);
    expect(await m.call("notify", { id: "r1", at: 0 })).toBe("did notify");
    expect(postMessage.mock.calls.map(([c]) => c)).toEqual([{ op: "ping", args: {}, id: 1 }, { op: "notify", args: { id: "r1", at: 0 }, id: 2 }]);
  });
  it("an older shell (no bridge version, no native list) still works; a newer one says what it takes", async () => {
    page(app);
    const old = await (await load())();
    expect(old).toMatchObject({ bridge: 0, native: [] });
    page((m) => (m.op === "ping" ? { version: "2", bridge: 2, ops: ["ping", "battery"], native: ["battery"] } : 42));
    const m = await (await load())();
    expect(m).toMatchObject({ bridge: 2, native: ["battery"] });
    expect(m!.has("battery")).toBe(true);
  });
  it("a page the app refuses (another origin, an iframe): none", async () => {
    page(() => Promise.reject(new Error("Only Utopia's own pages can use the Mac app")));
    expect(await (await load())()).toBeNull();
  });
  it("an op the app doesn't have yet rejects with its words", async () => {
    page((m) => (m.op === "ping" ? { version: "1.4.0", ops: ["ping"] } : Promise.reject(new Error(`${m.op} isn't in this Mac app yet`))));
    await expect((await (await load())())!.call("pickFolder")).rejects.toThrow("pickFolder isn't in this Mac app yet");
  });
});

describe("onDesktop and desktopFile (the ops that pick, record and save through the Mac app)", () => {
  const loadOn = async () => (vi.resetModules(), await import("@utopia/sync/desktop"));
  it("undefined with no Mac app or no such op, so the caller uses the browser's way", async () => {
    expect(await (await loadOn()).onDesktop("pickImage")).toBeUndefined();
    page((m) => (m.op === "ping" ? { version: "1", ops: ["ping"] } : 1));
    const { onDesktop, desktopFile } = await loadOn();
    expect(await onDesktop("pickImage")).toBeUndefined();
    expect(await desktopFile("pickImage")).toBeUndefined();
  });
  it("answers from the app; a picked file arrives as a blob URL, a cancel as null", async () => {
    let picked: unknown = { data: btoa("hi"), mime: "image/png", name: "a.png" };
    page((m) => (m.op === "ping" ? { version: "1", ops: ["ping", "pickImage", "savePhoto"] } : m.op === "pickImage" ? picked : "saved"));
    const urls: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (urls.push(b), `blob:${urls.length}`) }));
    const { onDesktop, desktopFile } = await loadOn();
    expect(await onDesktop("savePhoto", { data: "x" })).toBe("saved");
    expect(await desktopFile("pickImage")).toBe("blob:1");
    expect(urls[0].type).toBe("image/png");
    picked = null;
    expect(await desktopFile("pickImage")).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("the Windows and Linux app (desktop/tauri): the same door under another name", () => {
  const SHIM = /const SHIM: &str = r#"(.*?)"#;/s.exec(readFileSync("desktop/tauri/src/lib.rs", "utf8"))![1];
  afterEach(() => void delete g.utopiaDesktop);
  /** What Tauri gives a page (__TAURI_INTERNALS__.invoke) with the real shim on top. */
  const tauri = (answer: (c: { op: string; args: object }) => unknown) => {
    const invoke = vi.fn(async (cmd: string, a: { op: string; args: object }) => (cmd === "bridge" ? answer(a) : Promise.reject(new Error("no such command"))));
    const win: Record<string, unknown> = { __TAURI_INTERNALS__: { invoke } };
    new Function("window", SHIM)(win);
    g.utopiaDesktop = win.utopiaDesktop;
    return { win, invoke };
  };
  it("the shim adds one frozen global that invokes the bridge command; print goes to the system's dialog", async () => {
    const { win, invoke } = tauri(() => "ok");
    expect(Object.isFrozen(win.utopiaDesktop)).toBe(true);
    expect(await (win.utopiaDesktop as { call(o: string): Promise<unknown> }).call("clipboard")).toBe("ok");
    expect(invoke).toHaveBeenCalledWith("bridge", { op: "clipboard", args: {} });
    (win.print as () => void)();
    expect(invoke).toHaveBeenCalledWith("bridge", { op: "print", args: {} });
  });
  it("mac() answers with the shell's os and ops, as on the Mac", async () => {
    tauri((c) => (c.op === "ping" ? { version: "2.5.0", bridge: 2, os: "linux", ops: ["ping", "notify", "ble"], native: ["clipboard"] } : null));
    const d = await (await load())();
    expect(d).toMatchObject({ os: "linux", bridge: 2, native: ["clipboard"] });
    expect(d!.has("ble")).toBe(true);
    expect(d!.has("unlock")).toBe(false);
  });
});

describe("upgrading to 2.8.8 (ADR 0169)", () => {
  const disk = new Map<string, string>();
  const ping = { version: "1.4.0", ops: ["ping", "spotlight"] };
  const sent = (p: ReturnType<typeof page>) => p.postMessage.mock.calls.filter(([m]) => m.op === "spotlight").map(([m]) => m.args);
  const start = async (fail = false) => {
    const p = page((m) => (m.op === "ping" ? ping : fail ? Promise.reject(new Error("index busy")) : 0));
    await (await load())();
    await new Promise((r) => setTimeout(r, 0));
    return p;
  };
  beforeEach(() => (disk.clear(), void vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) })));
  afterEach(() => void vi.unstubAllGlobals());

  it("takes out what earlier builds put into Spotlight, once", async () => {
    expect(sent(await start())).toEqual([{}]);
    expect(sent(await start())).toEqual([]); // no later start pays for it
  });
  it("tries again at the next start when the system refused", async () => {
    expect(sent(await start(true))).toEqual([{}]);
    expect(sent(await start())).toEqual([{}]);
  });
  it("leaves the entries of a switch that is on", async () => {
    disk.set("utopia:phonefind", JSON.stringify({ on: ["habits"], held: "x" }));
    expect(sent(await start())).toEqual([]);
  });
});
