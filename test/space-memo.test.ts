// A sync round sets the content key again before it uses the space: the same key again must not throw the derived space away, or every round derives it anew.
import { describe, expect, it } from "vitest";
import { setRoot, space2 } from "@utopia/runtime/session/sync";

describe("the derived sync space", () => {
  it("is kept while the key stays the same, and derived again when it changes", () => {
    const code = "space memo code", key = () => new Uint8Array(32).fill(7);
    const bare = space2(code);
    setRoot(code);
    expect(space2(code)).toBe(bare);
    setRoot(code, key());
    const keyed = space2(code);
    expect(keyed.id).not.toBe(bare.id);
    setRoot(code, key());
    expect(space2(code)).toBe(keyed);
    setRoot(code, new Uint8Array(32).fill(8));
    expect(space2(code).id).not.toBe(keyed.id);
    setRoot(code);
    expect(space2(code).id).toBe(bare.id);
  });
});
