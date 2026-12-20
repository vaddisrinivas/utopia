import { describe, expect, it } from "vitest";
import { nativeArgs } from "../contracts/schemas";
import { NATIVE, natives, OPS_2_8, registerOps2_8, unsupported } from "../packages/native/registry";

registerOps2_8();
const ops = nativeArgs.options.map((o) => o.shape.native.value as string);
describe("2.8 native ops", () => {
  it("every new op in the contract resolves in the registry", () => {
    for (const k of Object.keys(OPS_2_8)) { expect(ops).toContain(k); expect(natives.has(k)).toBe(true); expect(k in NATIVE).toBe(true); }
  });
  it("the default run answers a typed unsupported", async () => {
    for (const k of Object.keys(OPS_2_8)) expect(await natives.get(k)!.run!({ kind: k, args: {}, a: {}, text: "", web: true, app: "x" })).toEqual(unsupported(k));
  });
  it("a later defineNative replaces the run and keeps the permission", async () => {
    const { defineNative } = await import("../packages/native/registry");
    defineNative("media.trim", { run: () => "ok" });
    expect(natives.get("media.trim")!.run!({} as never)).toBe("ok");
    expect(NATIVE["media.trim"]).toBeNull();
  });
});
