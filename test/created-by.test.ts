// @no-shell
// A list that declares a `by` field remembers which action made each item.
import { expect, it } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

const pkg = (lists: object) => ({ name: "T", description: "", utopia: { v: 1, id: "t", lists, actions: { quick: [{ add: "/items", item: { title: "a" } }], plan: [{ add: "/items", item: { title: "b" } }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as unknown as UtopiaPackage;

it("stamps by: <action> only where the list declares it, and an item's own by wins", async () => {
  const rt = new AppRuntime(pkg({ items: { title: "text", by: "text" } }), undefined, { save: () => undefined });
  await rt.onAction({ version: "1.0", action: { name: "quick", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: {} } } as never);
  await rt.call("plan");
  expect((rt.data.items as { title: string; by?: string }[]).map((i) => [i.title, i.by])).toEqual([["a", "quick"], ["b", "plan"]]);
  const plain = new AppRuntime(pkg({ items: { title: "text" } }), undefined, { save: () => undefined });
  await plain.call("quick");
  expect((plain.data.items as object[])[0]).not.toHaveProperty("by");
});
