// The web loads the date library after an app is already on screen (useApp: the runtime first, then loadTypes and take). A formula waiting for it is not a failure of the app.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const { AppRuntime } = await import("@utopia/runtime/runtime"); // its own module graph: no library loaded yet
const { catalogFile, ownData } = await import("@utopia/runtime/package");
const { loadTypes } = await import("@utopia/runtime/typefns");

it("opening Notes records no failure, and the week's count comes once the dates are in", async () => {
  const app = catalogFile(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))).app, failed: string[] = [];
  const rt = new AppRuntime(app, undefined, { failed: (_kind, m) => void failed.push(m) });
  expect(await loadTypes(app)).toBe(true); // they were not in when it opened
  rt.take(ownData(rt.data));
  expect(failed).toEqual([]);
  expect(rt.failures).toEqual([]);
  expect((rt.data.view as { s: { week: unknown } }).s.week).toBe(0);
});
