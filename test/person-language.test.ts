// Dates and sizes in a line a person reads follow the language they chose, not the device's.
import { afterEach, beforeEach, expect, it } from "vitest";
import { liveLine } from "@utopia/native/live";
import { answer } from "@utopia/runtime/bridge";
import { LIMITS } from "@utopia/runtime/package";
import { hook } from "@utopia/util/say";

const was = hook.locale;
beforeEach(() => { hook.locale = () => "de-DE"; });
afterEach(() => { hook.locale = was; });

it("a live card's end time", () => {
  expect(liveLine({ body: "Tea", until: new Date(2026, 11, 23, 15, 30).getTime() } as never)).toBe("Tea · until 15:30");
});
it("a message too big for the bridge", async () => {
  const r = JSON.parse((await answer({} as never, `{"utopia":1,"id":2,"x":"${"x".repeat(LIMITS.bridgeKB * 1024)}"}`))!);
  expect(r.error).toContain("1,0 MB; the limit is 1 MB");
});
