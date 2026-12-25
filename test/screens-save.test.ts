// A reminder the device refuses must not leave a saved row behind with the form still filled, or each retry adds another.
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";

const pkg = parseV1({
  name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["notify"], actions: { save: [
    { add: "/rows", value: { title: { "@path": "/draft/title" } } },
    { native: "notify", args: { title: "t", body: "b" } },
    { toast: "Reminder set" },
    { reset: "/draft" },
  ] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: [], draft: { title: "" } }, components: [{ id: "root", component: "Text", text: "x" }] } }],
});
const start = (notify: () => Promise<unknown>) => {
  const toasts: string[] = [];
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, toast: (m) => toasts.push(m), native: notify });
  rt.write("/draft/title", "Flight");
  return { rt, toasts, data: () => rt.data as { rows: unknown[]; draft: { title: string } } };
};

describe("save with a reminder", () => {
  it("refused: the row is saved once, the form clears, and only the reason is said", async () => {
    const w = start(async () => { throw new Error("Notifications are turned off"); });
    const r = await w.rt.call("save");
    expect(w.data().rows).toHaveLength(1);
    expect(w.data().draft.title).toBe("");
    expect(w.toasts).toEqual(["Notifications are turned off"]);
    expect(r).toEqual({ status: "partial", errors: ["Notifications are turned off"] });
  });
  it("a second tap while the permission question is open adds nothing", async () => {
    let answer = () => {};
    const w = start(() => new Promise<void>((ok) => (answer = ok)));
    const first = w.rt.call("save"), second = w.rt.call("save");
    answer();
    await Promise.all([first, second]);
    expect(w.data().rows).toHaveLength(1);
    expect(w.toasts).toEqual(["Reminder set"]);
  });
});
