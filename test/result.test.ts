// @no-shell
// What running an action returns (U066): ok, partial, rejected, cancelled, with the errors.
import { describe, expect, it } from "vitest";
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const app = { name: "R", description: "r", utopia: { v: 1, id: "r", permissions: ["web"], model: { items: { unique: [{ fields: ["name"] }] } }, lists: { items: { name: "text" } }, actions: {
  ok: [{ set: "/n", to: 1 }], dup: [{ add: "/items", item: { name: "a" } }], half: [{ native: "wait" }, { add: "/items", item: { name: "a" } }], stop: [{ native: "abort" }], ghost: [{ call: "ok" }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0, items: [{ id: "x", at: "t", name: "a" }] }, components: [{ id: "root", component: "Text", text: "hi" }] } }] } as unknown as UtopiaPackage;
const rt = () => new AppRuntime(app, undefined, { save: () => {}, toast: () => {}, native: async (k: string) => { if (k === "abort") throw Object.assign(new Error("cancelled"), { name: "AbortError" }); if (k === "wait") await null; return null; } } as never);

describe("action results", () => {
  it("ok when it ran; rejected, with the reason, when a rule said no before any device step", async () => {
    expect(await rt().call("ok")).toEqual({ status: "ok", errors: [] });
    const r = await rt().call("dup");
    expect(r.status).toBe("rejected");
    expect(r.errors[0]).toMatch(/name/);
  });
  it("partial after a device step, cancelled when it was aborted", async () => {
    expect((await rt().call("half")).status).toBe("partial");
    expect((await rt().call("stop")).status).toBe("cancelled");
  });
  it("a missing action rejects through onAction", async () => {
    const out = await rt().onAction({ version: "1.0", action: { name: "nope", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: {} } } as never);
    expect(out).toEqual({ status: "rejected", errors: ["No action nope"] });
  });
});
