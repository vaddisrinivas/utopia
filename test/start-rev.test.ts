// @vitest-environment jsdom
// Every start compares each shipped starter with the copy on the device by revision. Working one out converts the app and hashes it (about 150,000 JSON.stringify calls for the six, seconds on a phone): it is done once per text, not at each start.
import { writeFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "android" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
beforeEach(() => localStorage.clear());
/** The start-up loop as src/app/_layout.tsx has it, in a new process; `before` runs once the modules are loaded. */
const start = async (before?: (m: { library: typeof import("@utopia/device/device")["library"] }) => void) => {
  vi.resetModules();
  const { loadStarters, STARTER_IDS } = await import("@utopia/runtime/startersLoad"), { library } = await import("@utopia/device/device"), { rev } = await import("@utopia/spec/sign");
  await import("@utopia/runtime/starters");
  before?.({ library });
  const fresh = !localStorage.getItem("utopia:apps"), real = JSON.stringify, t = performance.now();
  let calls = 0;
  JSON.stringify = ((...a: Parameters<typeof real>) => (calls++, real(...a))) as typeof real;
  try {
    for (const p of await loadStarters()) { const have = library.get(p.utopia.id); if ((fresh && STARTER_IDS.includes(p.utopia.id)) || (have && rev(have) !== rev(p) && !library.signer(p.utopia.id))) library.install(p); }
    await new Promise((r) => setTimeout(r, 20));
  } finally { JSON.stringify = real; }
  if (process.env.START_LOG) writeFileSync(process.env.START_LOG, `${calls} calls ${Math.round(performance.now() - t - 20)} ms\n`, { flag: "a" });
  return { calls, library, rev };
};

it("a later start works out no revision again", async () => {
  await start();
  expect((await start()).calls).toBeLessThan(1000);
});
it("a starter changed on the device is still seen as another revision, and stays as the person made it", async () => {
  await start();
  const { library, rev } = await start(({ library }) => { const p = library.get("habits")!; localStorage.setItem("utopia:pkg:habits", JSON.stringify({ ...p, name: "Mine" })); localStorage.removeItem("utopia:shipped"); });
  expect(library.get("habits")!.name).toBe("Mine");
  expect((await start()).calls).toBeLessThan(1000); // the others are still remembered
  expect(rev(library.get("habits")!)).toBe(rev({ ...library.get("habits")! })); // the remembered one is the worked-out one
});
