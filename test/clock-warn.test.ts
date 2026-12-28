// A device whose own clock is wrong hears it from its relay's answer, before a count or an edit goes wrong by it.
import { beforeEach, expect, it, vi } from "vitest";
import { ls } from "./backupWorld";

const { library } = await import("@utopia/device/device"), { netFetch } = await import("@utopia/net/fetch");
await import("../src/shell/sys/banner");

const TITLE = "The date or time on this device is wrong";
const said = () => library.inbox().filter((x) => x.title === TITLE);
/** One round's answer from a relay whose clock is `min` ahead of this device's. */
const round = async (min: number, method = "POST", gate: "relays" | "hosts" = "relays", asleep = 0) => {
  const real = vi.fn(async () => { const r = new Response("{}", { headers: { date: new Date(Date.now() + min * 6e4).toUTCString() } }); if (asleep) vi.setSystemTime(Date.now() + asleep * 6e4); return r; });
  await netFetch("sync", { gate, real: real as never })("https://relay.example/v1/x", { method, ...(method === "POST" && { body: "{}" }) });
};
beforeEach(() => { ls.clear(); });

it("says once a day that this device's clock is behind or ahead", async () => {
  const had = said().length;
  await round(2); await round(-2); expect(said().length).toBe(had);
  await round(42); await round(42);
  expect(said().length).toBe(had + 1);
  expect(said()[0].body).toMatch(/about 42 min behind/);
});
it("goes only by a relay's answer to something sent: a kept page or another site proves nothing", async () => {
  const had = said().length;
  await round(42, "GET"); await round(42, "POST", "hosts");
  expect(said().length).toBe(had);
});
it("a device asleep while it sent isn't told its clock is wrong; one that is wrong still is", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const had = said().length; await round(0, "POST", "relays", 40); await round(3, "POST", "relays", 40); expect(said().length).toBe(had);
    await round(-42, "POST", "relays", 40); expect(said()[0].body).toMatch(/about 42 min ahead/);
  } finally { vi.useRealTimers(); }
});
it("Clear inbox doesn't bring it back the same day", async () => {
  await round(42); expect(said().length).toBe(1);
  library.clearInbox(); await round(42); expect(said().length).toBe(0);
});
