// @no-shell
// Phones: the sandbox is a native module that installs itself when first asked for.
import { describe, expect, it, vi } from "vitest";

const asked = vi.hoisted(() => vi.fn((name: string) => { if (name === "UtopiaSandbox") (globalThis as { __utopiaSandbox?: unknown }).__utopiaSandbox = { create: () => 1, eval: () => '{"ok":true,"v":"2"}', dispose: () => undefined }; return null; }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: asked, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null })); // as test/setup/app.ts, with the module asked for

const { createEngine } = await import("@utopia/runtime/wasm/engine.native");

describe("on a phone", () => {
  it("asks for the sandbox module before saying it is missing", async () => {
    const sb = await createEngine([], async () => null);
    expect(await sb.eval("1 + 1")).toBe("2");
  });
});
