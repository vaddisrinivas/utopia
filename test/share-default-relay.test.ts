// @no-shell
// Zero-config sharing: no relay typed -> the default relay, and the invite carries it.
import { describe, expect, it } from "vitest";
import { DEFAULT_RELAY, joinShare, newShare, shareText } from "@utopia/runtime/session/shared";

describe("default relay", () => {
  it("a blank relay uses the default and the invite round-trips it", () => {
    const c = newShare("  ", "groceries");
    expect(c.relay).toBe(DEFAULT_RELAY);
    expect(joinShare(shareText(c)).relay).toBe(DEFAULT_RELAY);
  });
  it("a typed relay wins and is trimmed", () => expect(newShare(" https://r.example ", "a").relay).toBe("https://r.example"));
});
