// @no-shell
import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import type { UtopiaPackage } from "@utopia/runtime/package";

const ev = { action: { name: "act", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: {} } } as never;
const start = { items: [{ id: "a", name: "old", qty: 1, done: false }], note: "keep", obj: { k: 1 } };
const make = (answer: string, into = "/items") => {
  const toasts: string[] = [];
  const pkg = {
    name: "A", description: "",
    utopia: { v: 1, id: "a", lists: { items: { name: "text", qty: "number", done: "bool" } }, actions: { act: [{ inc: "/n" }, { ask: "x", into, json: true }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { ...start, n: 0 }, components: [{ id: "root", component: "Text", text: "x" }] } }],
  } as unknown as UtopiaPackage;
  const rt = new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ask: async () => answer });
  return { rt, toasts };
};
const ask = async (answer: unknown, into?: string) => {
  const m = make(typeof answer === "string" ? answer : JSON.stringify(answer), into);
  await m.rt.onAction(ev);
  return m;
};

describe("ask json into a list is checked", () => {
  it("a good answer lands, with ids", async () => {
    const { rt, toasts } = await ask([{ name: "x", qty: 2, done: true }]);
    expect(rt.failures).toEqual([]);
    expect(toasts).toEqual([]);
    expect(rt.data.items).toEqual([{ id: expect.stringMatching(/^[0-9a-f]{16}$/), name: "x", qty: 2, done: true }]);
  });
  it("drops junk fields and non-objects, coerces typed values, keeps the AI's id", async () => {
    const { rt } = await ask([{ id: "p1", name: "x", qty: "1,200", done: "yes", evil: 1 }, "junk", 5, { name: "y", qty: "lots", done: "no" }]);
    expect(rt.data.items).toEqual([
      { id: "p1", name: "x", qty: 1200, done: true },
      { id: expect.any(String), name: "y", qty: "lots", done: false },
    ]);
  });
  it("unwraps an object with a single list field", async () => {
    const { rt } = await ask({ items: [{ name: "w", qty: "3" }] });
    expect(rt.data.items).toEqual([{ id: expect.any(String), name: "w", qty: 3 }]);
  });
  it("refuses prose, an object, a number, and a list with nothing usable; the list stays", async () => {
    for (const a of ["Sure! Here you go", { name: "x" }, { a: [], b: [] }, 7, [], ["a", 1]]) {
      const { rt, toasts } = await ask(a);
      expect(rt.data.items).toEqual(start.items);
      expect(rt.data.n).toBe(1); // earlier step stays: the failure came after an await
      expect(rt.failures).toEqual(["The AI's answer didn't fit items"]);
      expect(toasts).toEqual(["Stopped halfway: The AI's answer didn't fit items"]);
    }
  });
  it("a list with no declared shape must still get a list, whose items stay as they are", async () => {
    const m = make('["a","b"]', "/free");
    m.rt.data = { ...m.rt.data, free: [] };
    await m.rt.onAction(ev);
    expect(m.rt.data.free).toEqual(["a", "b"]);
    const p = make("hi", "/free");
    p.rt.data = { ...p.rt.data, free: [] };
    await p.rt.onAction(ev);
    expect(p.rt.data.free).toEqual([]);
    expect(p.rt.failures).toEqual(["The AI's answer didn't fit free"]);
  });
  it("a non-list target behaves as before", async () => {
    expect((await ask({ k: 2 }, "/obj")).rt.data.obj).toEqual({ k: 2 });
    expect((await ask("hello", "/obj")).rt.data.obj).toBe("hello");
    expect((await ask(["x", 1], "/fresh")).rt.data.fresh).toEqual(["x", 1]);
    expect((await ask({ k: 2 }, "/note")).rt.failures).toEqual([]);
  });
});
