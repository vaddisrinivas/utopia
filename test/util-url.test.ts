import { describe, expect, it } from "vitest";
import { joinUrl, trimSlash } from "@utopia/util/url";

describe("util/url", () => {
  it("trimSlash drops trailing slashes only", () => {
    expect(trimSlash("https://a/b//")).toBe("https://a/b");
    expect(trimSlash("https://a/b")).toBe("https://a/b");
    expect(trimSlash("/a/b/")).toBe("/a/b");
    expect(trimSlash("")).toBe("");
  });
  it("joinUrl uses exactly one slash", () => {
    expect(joinUrl("https://a/", "/x/y")).toBe("https://a/x/y");
    expect(joinUrl("https://a", "x")).toBe("https://a/x");
  });
});
