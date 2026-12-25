// @vitest-environment jsdom
// @no-shell
// The one action engine (ADR 0041): args, consent per caller, run, output, for a plugin capability, a native call and an app action.
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" } })) }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => true, onRan: () => () => undefined, told: () => undefined, runHeadless: async (_a: string, action: string) => (action === "bad" ? ({ nope: 1 } as never) : { ok: true, text: "Done" }) }));
vi.mock("@utopia/runtime/registry", () => ({ findAction: (app: string, action: string) => (app === "tasks" && action !== "ghost" ? {} : undefined), validate: (_a: string, _b: string, i: object) => ({ ...i, shaped: true }) }));
const { run, offer, descriptorOf } = await import("@utopia/runtime/capabilities");
const { capabilityDescriptor } = await import("../contracts/schemas");
const by = (kind: "app" | "flow" | "ai" | "mcp" | "link", id = "x") => ({ kind, id });

describe("run", () => {
  it("a plugin capability: arguments checked, permission held", async () => {
    offer({ id: "engine.echo", perm: "notify", args: z.object({ n: z.number() }), run: (a) => a.n });
    expect((await run({ cap: "engine.echo", args: { n: "x" }, caller: by("app"), held: ["notify"] })).text).toMatch(/engine.echo: n/);
    expect((await run({ cap: "engine.echo", args: { n: 1 }, caller: by("app"), held: [] })).text).toMatch(/needs the notify permission/);
    expect(await run({ cap: "engine.echo", args: { n: 1 }, caller: by("app"), held: ["notify"] })).toMatchObject({ ok: true, value: 1 });
  });
  it("a native call from a screen: the app's declared permissions decide", async () => {
    const exec = vi.fn(() => "buzzed");
    expect((await run({ cap: "device.haptic", caller: by("app", "a"), meta: { v: 1, id: "a", permissions: [] } as never, exec })).ok).toBe(true);
    expect((await run({ cap: "device.nope", caller: by("app", "a"), meta: { v: 1, id: "a" } as never, exec })).text).toMatch(/Unknown native/);
  });
  it("an app's action: the AI asks first for what takes something away; MCP only runs what the app lists", async () => {
    expect((await run({ cap: "tasks.clear_done", caller: by("ai") })).text).toMatch(/say yes first/);
    expect((await run({ cap: "tasks.clear_done", caller: by("ai"), approved: true })).ok).toBe(true);
    expect((await run({ cap: "tasks.ghost", caller: by("mcp") })).text).toMatch(/no action ghost/);
    expect((await run({ cap: "tasks.add", caller: by("flow") })).ok).toBe(true);
  });
  it("what comes back is checked", async () => {
    expect((await run({ cap: "tasks.bad", caller: by("flow") })).text).toMatch(/isn't a result/);
  });
  it("describes an app's action as a capability descriptor", () => {
    const d = descriptorOf({ app: "tasks", appName: "Tasks", action: "clear_done", name: "Clear done", args: [{ name: "n", type: "number" }] });
    expect(capabilityDescriptor.safeParse(d).success).toBe(true);
    expect(d.annotations.destructiveHint).toBe(true);
  });
});
