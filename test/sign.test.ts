// Signed packages: tampering is caught, and updates must come from the same publisher.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { admit, keygen, sign, verify, type Signed } from "../src/utopia/sign";

const app = (): Signed => JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));

describe("signatures", () => {
  const me = keygen(), stranger = keygen();

  it("verifies, and catches any change after signing", () => {
    const signed = sign(app(), me.secret);
    expect(verify(signed)).toBe(me.key);
    expect(verify({ ...signed, name: "Habits (totally legit)" })).toBe(false);
    expect(verify(app())).toBeNull();
  });

  it("pins the first publisher; refuses tampered apps and other publishers' updates", () => {
    const pinned = admit(sign(app(), me.secret), "");
    expect(pinned).toBe(me.key);
    expect(admit(sign({ ...app(), description: "v2" }, me.secret), pinned)).toBe(me.key); // a real update
    expect(() => admit(sign({ ...app(), description: "evil" }, stranger.secret), pinned)).toThrow(/isn't from the publisher/);
    expect(() => admit(app(), pinned)).toThrow(/isn't from the publisher/); // unsigned downgrade
    expect(() => admit({ ...sign(app(), me.secret), name: "x" }, "")).toThrow(/changed after it was signed/);
    expect(admit(app(), "")).toBe(""); // unsigned, never pinned: allowed, shown as unsigned
  });
});
