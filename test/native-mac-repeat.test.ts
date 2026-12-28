// What native() hands the Mac app's shell, and what it lets go of there.
import { beforeEach, expect, it, vi } from "vitest";

const call = vi.fn(async (_kind: string, _args?: unknown): Promise<unknown> => "added");
vi.mock("@utopia/sync/desktop", async (orig) => ({ ...(await orig<object>()), desktop: async () => ({ native: ["addEvent", "awake"], has: () => true, call }) }));
const page = new EventTarget();
vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
const { native } = await import("@utopia/native/device");
const { release } = await import("@utopia/util/held");
vi.stubGlobal("window", { utopiaMac: {} }); // after the imports: a window makes Expo look for a document
const sent = (kind: string) => call.mock.calls.filter(([k]) => k === kind).map(([, a]) => a), tick = () => new Promise((r) => setTimeout(r));
beforeEach(() => void call.mockClear());

it("hands the Mac a rule as repeat, and refuses one it can't say", async () => {
  await native("addEvent", { title: "T", rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4" });
  expect(call.mock.calls[0][1]).toMatchObject({ repeat: { freq: "weekly", interval: 2, count: 4, days: [2, 4] } });
  await expect(native("addEvent", { title: "T", rule: "FREQ=MONTHLY;BYDAY=-1TH" })).rejects.toThrow("repeat");
});
it("an event goes to its own time, says it was added, and a date nobody can read is refused", async () => {
  expect(await native("addEvent", { title: "T", at: "2026-12-23T09:00" })).toBe(true);
  await native("addEvent", { title: "T", start: "2026-12-24" });
  await native("addEvent", { title: "T", at: 1_700_000_000_000 });
  expect(sent("addEvent").map((a) => (a as { at: number }).at)).toEqual([+new Date(2026, 11, 23, 9), +new Date(2026, 11, 24, 9), 1_700_000_000_000]);
  await expect(native("addEvent", { title: "T", at: "x" })).rejects.toThrow("isn't a date");
  expect(sent("addEvent")).toHaveLength(3);
});
it("the display stays on until the last app that asked lets go", async () => {
  await native("awake", true, "a");
  await native("awake", undefined, "b");
  await native("awake", false, "b");
  expect(sent("awake")).toEqual([{ on: true }, { on: true }]);
  release("a", undefined, true); // its screen closed
  await tick();
  expect(sent("awake").at(-1)).toEqual({ on: false });
});
it("a sound the Mac plays can be stopped, by its own app, until it has ended", async () => {
  const url = "https://x.test/a.mp3", stops = () => sent("play").filter((a) => (a as { stop?: boolean }).stop).length;
  await native("play", url, "a");
  await native("loop", { stop: true }, "b");
  expect(stops()).toBe(0);
  await native("loop", { stop: true }, "a");
  expect(stops()).toBe(1);
  await native("play", url, "a");
  await native("play", url, "b"); // takes the place of a's
  release("a");
  expect(stops()).toBe(1);
  page.dispatchEvent(new CustomEvent("utopia-mac", { detail: { op: "play", do: "end" } }));
  release("b");
  expect(stops()).toBe(1);
});
it("a voice note the Mac can't open is left to the page", async () => {
  const web = vi.stubGlobal("fetch", async () => ({ blob: async () => new Blob([new Uint8Array(2)], { type: "audio/webm;codecs=opus" }) }));
  await native("play", "blob:note", "c").catch(() => undefined); // no player here
  expect(sent("play")).toEqual([]);
  web.stubGlobal("fetch", async () => ({ blob: async () => new Blob([new Uint8Array(2)], { type: "audio/mp4" }) }));
  await native("play", "blob:note", "c");
  expect(sent("play")).toMatchObject([{ mime: "audio/mp4" }]);
});
