// @no-shell
// What is typed can write several values at once (a note's text, its time, its plain copy). The first is saved at once, the rest together, before anything else runs.
import { expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import type { UtopiaPackage } from "@utopia/runtime/package";

const app = { name: "Note", description: "", utopia: { v: 1, id: "note" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { text: "", at: "", copy: "" }, components: [{ id: "root", component: "Text", text: "x" }] } }] } as unknown as UtopiaPackage;
const start = () => {
  const saved: Record<string, unknown>[] = [], rt = new AppRuntime(app, undefined, { save: (d) => void saved.push(d) });
  saved.length = 0;
  return { saved, rt, type: (k: string, v: string) => rt.processor.setData(rt.current, `/${k}`, v) };
};

it("values written together: the first is saved at once, the rest in one save", async () => {
  const { saved, type } = start();
  type("text", "hello");
  expect(saved.map((d) => d.text)).toEqual(["hello"]);
  type("at", "now"); type("copy", "hel"); type("copy", "hello");
  await Promise.resolve();
  expect(saved).toHaveLength(2);
  expect(saved[1]).toMatchObject({ text: "hello", at: "now", copy: "hello" });
});
it("typed at two moments: saved at each", async () => {
  const { saved, type } = start();
  type("text", "a"); await Promise.resolve();
  type("text", "ab"); await Promise.resolve();
  expect(saved.map((d) => d.text)).toEqual(["a", "ab"]);
});
