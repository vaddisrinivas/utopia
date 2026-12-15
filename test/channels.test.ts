// Channel pointers (H089): signed, replay-proof, with a deny list and a minimum.
import { describe, expect, it } from "vitest";
import { choose, older, stillAllowed, type Pointer } from "../packages/sync/channels";
import { keygen, sign } from "../packages/sync/sign";

const k = keygen(), other = keygen();
const ptr = (o: Partial<Pointer> = {}, secret = k.secret) => sign({ channel: "stable", version: "1.4.0", at: 10, ...o } as Pointer, secret);

describe("release channels", () => {
  it("takes a signed pointer for its channel", () => {
    expect(choose(ptr(), k.key, "stable")).toEqual({ use: "1.4.0" });
    expect(choose(ptr({ channel: "beta" }), k.key, "stable").use).toBeNull();
    expect(choose(ptr({}, other.secret), k.key, "stable").reason).toMatch(/signed/);
    expect(choose({ ...ptr(), version: "9.9.9" }, k.key, "stable").reason).toMatch(/signed/); // changed after signing
  });
  it("won't go back to an older pointer, but a rollback is a newer pointer naming an older version", () => {
    expect(choose(ptr({ at: 5 }), k.key, "stable", { version: "1.4.0", at: 10 }).reason).toMatch(/older/);
    expect(choose(ptr({ at: 11, version: "1.3.0" }), k.key, "stable", { version: "1.4.0", at: 10 })).toEqual({ use: "1.3.0" });
  });
  it("deny list and minimum stop a version in use", () => {
    const p = ptr({ deny: ["1.4.0"], min: "1.2.0" });
    expect(stillAllowed("1.4.0", p)).toBe(false);
    expect(stillAllowed("1.1.9", p)).toBe(false);
    expect(stillAllowed("1.3.0", p)).toBe(true);
    expect(choose(p, k.key, "stable").use).toBeNull(); // the pointer's own version is denied
    expect(older("1.10.0", "1.9.0")).toBe(false);
  });
});
