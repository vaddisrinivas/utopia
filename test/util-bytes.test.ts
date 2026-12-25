// @no-shell
import { describe, expect, it } from "vitest";
import { b64, basicAuth, concat, hex, unb64, unutf8, utf8 } from "@utopia/util/bytes";
import { utopiaFunctions as functions } from "@utopia/runtime/functions";

describe("util/bytes", () => {
  it("b64 and unb64 round trip, standard and url-safe", () => {
    const u = Uint8Array.from([251, 255, 254, 0, 1]);
    expect(b64(u)).toBe("+//+AAE=");
    expect(b64(u, true)).toBe("-__-AAE");
    expect(unb64("-__-AAE")).toEqual(u);
    expect(unb64("+//+\nAAE=")).toEqual(u);
    expect(unb64("")).toEqual(new Uint8Array());
  });
  it("b64 handles inputs past one 32 KiB chunk and ArrayBuffer", () => {
    const big = new Uint8Array(100_000).map((_, i) => i % 251);
    expect(unb64(b64(big))).toEqual(big);
    expect(unb64(b64(big.buffer))).toEqual(big);
  });
  it("utf8, unutf8, concat, hex, basicAuth", () => {
    expect(unutf8(utf8("héllo ✓"))).toBe("héllo ✓");
    expect(concat(Uint8Array.of(1), new Uint8Array(), Uint8Array.of(2, 3))).toEqual(Uint8Array.of(1, 2, 3));
    expect(hex(Uint8Array.of(0, 255))).toBe("00ff");
    expect(basicAuth("u", "p:é")).toBe(`Basic ${btoa("u:p:\u00c3\u00a9")}`);
  });
  it("base64Encode and base64Decode are registered by name", () => {
    const run = (n: string, a: Record<string, unknown>) => (functions as never as Record<string, { run: (a: unknown) => unknown }>)[n].run(a);
    expect(run("base64Encode", { value: "hi ✓" })).toBe("aGkg4pyT");
    expect(run("base64Decode", { value: "aGkg4pyT" })).toBe("hi ✓");
    expect(run("base64Encode", { value: "??>", url: true })).toBe("Pz8-");
  });
});
