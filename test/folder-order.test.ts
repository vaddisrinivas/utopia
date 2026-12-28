// Two devices hold the same content in an order of their own. A round that brings nothing new leaves every file of the folder as it is.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clock, cloud, device, on, pass, sync } from "./support/journeyWorld";
import { parseV1 } from "./support/v1";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: clock.now }));
afterAll(() => void vi.useRealTimers());
const app = parseV1({ name: "notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });

it("two devices with nothing new don't write the folder's files over in turns", async () => {
  cloud.files.clear();
  const a = await device("a", "folder order river stone"), b = await device("b", "folder order river stone"), type = (d: typeof a, text: string) => { on(d).save("notes", { items: [{ id: "one", text }] } as never); pass(1000); };
  for (const d of [a, b]) d.disk.store.set("utopia:storePlain", "1");
  on(a).install(app); type(a, "start");
  for (const d of [a, b, a]) await sync(d);
  type(a, "from a"); type(b, "from b");
  for (const d of [a, b, a, b]) await sync(d);
  const was = new Map(cloud.files);
  for (const d of [a, b, a, b, b, a]) await sync(d);
  expect([...cloud.files].filter(([f, t]) => was.get(f) !== t).map(([f]) => f)).toEqual([]);
  type(b, "newer"); await sync(b); await sync(a); // and what is new still arrives
  expect(JSON.stringify(on(a).data("notes"))).toContain("newer");
});
