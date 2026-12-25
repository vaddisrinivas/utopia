// A settings search without a match hands the whole typed line to Ask Utopia, with the characters an address would cut (&, #, +).
import { describe, expect, it, vi } from "vitest";
const push = vi.hoisted(() => vi.fn());
vi.mock("expo-router", () => ({ router: { push } }));
import app from "../apps/system/sections.utopia.json";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parsePackage } from "@utopia/runtime/package";
await import("../src/shell/sys/nav");
const { run } = (await import("../src/shell/capabilities")).scope(["nav.go"], true);

const LINE = "salt & pepper #1 + 2";
describe("Ask Utopia from the settings search", () => {
  it("the button sends the route and the line apart", async () => {
    const native = vi.fn(async () => undefined), pkg = parsePackage(app, true), rt = new AppRuntime(pkg, { q: LINE } as never, { native, sys: () => ({}) });
    const go = JSON.stringify(pkg.messages).match(/"id":"noneGo".*?"context":(\{.*?\}\})/)![1];
    expect(JSON.parse(go)).toEqual({ to: "/chat", q: { "@path": "/q" } });
    await rt.onAction({ version: "v1.0", action: { name: "visit", surfaceId: "sections", sourceComponentId: "noneGo", timestamp: new Date().toISOString(), context: { to: "/chat", q: LINE } } } as never);
    expect(native).toHaveBeenCalledWith("sys.nav.go", expect.objectContaining({ to: "/chat", q: LINE }));
  });
  it("the call encodes the line, and a plain route stays plain", async () => {
    await run("nav.go", { to: "/chat", q: LINE });
    expect(push).toHaveBeenLastCalledWith({ pathname: "/chat", params: { q: LINE } });
    await run("nav.go", { to: "/settings/ai" });
    expect(push).toHaveBeenLastCalledWith("/settings/ai");
  });
});
