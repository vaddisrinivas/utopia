// A live room still being opened when the game is left, or asked for again, is closed: nobody waits on a room without a screen (src/games/liveHost.ts).
import { expect, it, vi } from "vitest";

const rooms: { closed: boolean; done(): void }[] = [];
vi.mock("@utopia/sync/live", async (orig) => ({ ...(await orig<object>()), host: () => new Promise((ok) => {
  const room = { closed: false, close: () => void (room.closed = true), asking: () => [], players: () => [], done: () => ok(room) };
  rooms.push(room);
}) }));
const { liveFor } = await import("../src/games/liveHost");

it("closes a room that opens after the game was left, and keeps only the last one asked for", async () => {
  const ui = vi.fn(), ctl = liveFor({ relay: "https://relay.test", name: "n", emit() {}, ask: async () => true, ui, rtc: class {} as never });
  const left = ctl.live.host({ layout: {} as never, max: 4 });
  ctl.end();
  rooms[0]!.done();
  await left.catch(() => undefined);
  expect([rooms[0]!.closed, ui.mock.lastCall![0]]).toEqual([true, null]);
  const first = ctl.live.host({ layout: {} as never, max: 4 }), second = ctl.live.host({ layout: {} as never, max: 4 });
  rooms[2]!.done();
  rooms[1]!.done();
  await Promise.allSettled([first, second]);
  expect([rooms[1]!.closed, rooms[2]!.closed]).toEqual([true, false]);
});
