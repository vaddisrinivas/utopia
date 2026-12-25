import { describe, expect, it } from "vitest";
import { trimSlash } from "@utopia/util/url";

describe("util/url", () => {
  it("trimSlash drops trailing slashes only", () => {
    expect(trimSlash("https://a/b//")).toBe("https://a/b");
    expect(trimSlash("https://a/b")).toBe("https://a/b");
    expect(trimSlash("/a/b/")).toBe("/a/b");
    expect(trimSlash("")).toBe("");
  });
});
