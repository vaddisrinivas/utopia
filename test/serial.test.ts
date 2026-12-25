// The Mac app's one serial port (fake bridge): the first open receives data, and the port belongs to the app that opened it last.
import { afterEach, describe, expect, it, vi } from "vitest";

const mac = vi.hoisted(() => ({ isOpen: false, data: [] as string[], log: [] as string[] }));
vi.mock("@utopia/sync/desktop", () => ({
  desktop: async () => ({ has: () => true }),
  onDesktop: async (op: string) => {
    mac.log.push(op);
    if (op === "serialOpen") mac.isOpen = true;
    else if (op === "serialClose") mac.isOpen = false;
    else if (!mac.isOpen) throw new Error("No port open");
    else if (op === "serialRead") return mac.data.shift() ?? "";
  },
}));

const { natives } = await import("@utopia/native/registry");
await import("@utopia/native/serial");
const { release } = await import("@utopia/util/held");
const call = async (kind: string, a: Record<string, unknown> = {}, app = "one") => natives.get(kind)!.run!({ kind, args: a, a, text: "", web: true, app });

afterEach(() => (release("one"), release("two")));

describe("the Mac app's serial port", () => {
  it("receives data on the first open", async () => {
    mac.data = [btoa("hi")];
    await call("serialOpen");
    await new Promise((r) => setTimeout(r, 20));
    expect(await call("serialRead")).toEqual({ hex: "6869", text: "hi" });
  });
  it("says there is no port once the device is gone, not that nothing arrived", async () => {
    await call("serialOpen");
    mac.isOpen = false; // unplugged: the next read from it fails
    await vi.waitFor(async () => await expect(call("serialRead")).rejects.toThrow("No port open"));
  });
  it("belongs to one app at a time", async () => {
    await call("serialOpen", {}, "one");
    await call("serialOpen", {}, "two");
    await expect(call("serialWrite", { text: "x" }, "one")).rejects.toThrow("No port open");
    await call("serialWrite", { text: "x" }, "two");
    expect(await call("serialClose", {}, "one")).toBe(false);
    expect(mac.isOpen).toBe(true);
  });
  it("is closed when its app lets go of everything", async () => {
    await call("serialOpen");
    release("one");
    await vi.waitFor(() => expect(mac.isOpen).toBe(false));
  });
});
