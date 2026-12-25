// @no-shell
import { describe, expect, it, vi } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parsePackage } from "@utopia/runtime/package";
import app from "../apps/system/start.utopia.json";

describe("Home with one workspace", () => {
  it("has a button to workspace settings beside Edit Home", async () => {
    const native = vi.fn(async () => undefined), pkg = parsePackage(app, true), rt = new AppRuntime(pkg, undefined, { native, sys: () => ({}) });
    const all = JSON.stringify(pkg.messages);
    expect(all).toContain('"children":["pgEdit","pgSpaces"]');
    await rt.onAction({ version: "v1.0", action: { name: "nav", surfaceId: "start", sourceComponentId: "pgSpaces", timestamp: new Date().toISOString(), context: { to: "/settings/workspaces" } } } as never);
    expect(native).toHaveBeenCalledWith("sys.nav.go", expect.objectContaining({ to: "/settings/workspaces" }));
  });
});
