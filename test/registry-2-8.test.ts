import { describe, expect, it, vi } from "vitest";
import { nativeArgs } from "../contracts/schemas";
import { NATIVE, natives, OPS_2_8, registerOps2_8, unsupported } from "@utopia/native/registry";

registerOps2_8();
const ops = nativeArgs.options.map((o) => o.shape.native.value as string);
describe("2.8 native ops", () => {
  it("every new op in the contract resolves in the registry", () => {
    for (const k of Object.keys(OPS_2_8)) { expect(ops).toContain(k); expect(natives.has(k)).toBe(true); expect(k in NATIVE).toBe(true); }
  });
  it("the default run answers a typed unsupported", async () => {
    vi.resetModules(); // the shared setup loads the device layer, whose media lane already replaced two runs; a fresh registry holds only the defaults
    const r = await import("@utopia/native/registry");
    r.registerOps2_8();
    for (const k of Object.keys(r.OPS_2_8)) expect(await r.natives.get(k)!.run!({ kind: k, args: {}, a: {}, text: "", web: true, app: "x" })).toEqual(r.unsupported(k));
  });
  it("a later defineNative replaces the run and keeps the permission", async () => {
    const r = await import("@utopia/native/registry"); // the same fresh registry the last test made
    r.defineNative("media.trim", { run: () => "ok" });
    expect(r.natives.get("media.trim")!.run!({} as never)).toBe("ok");
    expect(r.NATIVE["media.trim"]).toBeNull();
  });
});
