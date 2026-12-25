// A clock that was ahead for a while: a device without device keys still asks whether your other devices turned them on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ls } from "./backupWorld";

const { follow } = await import("@utopia/sync/devicesync");
const NOW = new Date(2026, 11, 23, 12).getTime(), MIN = 6e4, DAY = 864e5;
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: NOW }); ls.clear(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("asking the relay whether device keys are on", () => {
  /** Asked once at `first`, then at `then`: is the relay asked again? */
  const again = async (first: number, then: number) => {
    let n = 0;
    vi.stubGlobal("fetch", async () => (n++, new Response(JSON.stringify({ rev: 0 }), { headers: { "content-type": "application/json" } })));
    const go = (at: number) => (vi.setSystemTime(at), follow({ relay: "http://127.0.0.1:9", code: "clock-test-code-aaaa" } as never, "Phone").catch(() => undefined));
    await go(first); const once = n; expect(once).toBeGreaterThan(0);
    await go(then); return n > once;
  };
  it("after 11 minutes, not after 9", async () => { expect(await again(NOW, NOW + 11 * MIN)).toBe(true); ls.clear(); expect(await again(NOW, NOW + 9 * MIN)).toBe(false); });
  it("asked while the clock was a day or a year ahead: again as soon as it is right", async () => { for (const by of [DAY, 366 * DAY]) { ls.clear(); expect(await again(NOW + by, NOW)).toBe(true); } });
});
