// @utopia/runtime/wasm contract: the permission table behind every sandbox backend (pure, no engine started).
import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITS, SandboxError, createSandbox, entryOf, grantedNames, makeDispatcher, type HostEntry } from "@utopia/runtime/wasm";

const table: Record<string, HostEntry> = {
  add: (a, b) => (a as number) + (b as number),
  quiet: () => undefined,
  secret: { permission: "contacts", fn: () => "s" },
};

describe("wasm exports", () => {
  it("has the expected kinds", () => {
    for (const f of [createSandbox, entryOf, grantedNames, makeDispatcher]) expect(typeof f).toBe("function");
    expect(typeof SandboxError).toBe("function");
    expect(DEFAULT_LIMITS).toMatchObject({ timeoutMs: expect.any(Number), memoryBytes: expect.any(Number) });
  });
});

describe("permission table", () => {
  it("entryOf accepts a bare function or {fn, permission}", () => {
    expect(entryOf(table.secret)).toMatchObject({ permission: "contacts" });
    expect(entryOf(table.add).permission).toBeUndefined();
  });
  it("grantedNames lists ungated names plus the ones whose permission is granted", () => {
    expect(grantedNames({ permissions: [], hostFunctions: table })).toEqual(["add", "quiet"]);
    expect(grantedNames({ permissions: ["contacts"], hostFunctions: table })).toEqual(["add", "quiet", "secret"]);
  });
  it("makeDispatcher calls granted functions, maps undefined to null, and refuses the rest as permission errors", async () => {
    const d = makeDispatcher({ permissions: [], hostFunctions: table });
    expect(await d("add", [2, 3])).toBe(5);
    expect(await d("quiet", [])).toBeNull();
    await expect(d("secret", [])).rejects.toMatchObject({ kind: "permission" });
    await expect(d("missing", [])).rejects.toBeInstanceOf(SandboxError);
  });
});
