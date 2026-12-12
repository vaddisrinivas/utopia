// The Mac bridge from the page's side: the real shim (desktop/mac/shim.js) over a fake WebKit handler, and no bridge at all.
// The origin rule itself is native; desktop/mac/check.swift tests it in a real web view (scripts/mac.sh check).
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const SHIM = readFileSync("desktop/mac/shim.js", "utf8");
const g = globalThis as Record<string, unknown>;
const load = async () => (vi.resetModules(), (await import("../packages/native/mac")).mac);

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
