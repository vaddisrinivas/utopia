// @no-shell
// A first visit with the network down must not leave the catalog empty for the rest of the session: Try again and Discover ask again.
import { expect, it, vi } from "vitest";
import { catalog } from "../packages/runtime/bundled.web";

it("asks again after the index could not be fetched", async () => {
  let online = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!online) throw new TypeError("offline");
    return new Response(JSON.stringify({ apps: url.includes("catalog-games") ? [] : [{ name: "Notes", url: "apps/notes.utopia.json", utopia: { v: 1, id: "notes" } }] }));
  }));
  expect((await catalog()).some((p) => p.utopia.id === "notes")).toBe(false);
  online = true;
  expect((await catalog()).some((p) => p.utopia.id === "notes")).toBe(true);
});
