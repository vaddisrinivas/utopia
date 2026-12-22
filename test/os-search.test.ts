// The native boundary (packages/sync/osSearch.ts): a no-op until a build registers an indexer, and it never throws.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "ios" } })) }));
const { registerOSIndexer, osSearchAvailable, publishOSIndex, clearOSIndex } = await import("@utopia/sync/osSearch");
const items = [{ id: "a/1", app: "a", appName: "A", title: "t", subtitle: "s", url: "utopia://app/a?item=1", keywords: ["A"] }];

afterEach(() => registerOSIndexer(null));

describe("osSearch", () => {
  it("offers nothing until an indexer is registered", async () => {
    expect(osSearchAvailable()).toBe(false);
    expect(await publishOSIndex(items)).toBe(0);
  });
  it("hands items to a registered indexer and reports the count", async () => {
    const set = vi.fn();
    registerOSIndexer({ set });
    expect(osSearchAvailable()).toBe(true);
    expect(await publishOSIndex(items)).toBe(1);
    expect(set).toHaveBeenCalledWith(items);
  });
  it("swallows a native failure rather than breaking search", async () => {
    registerOSIndexer({ set: () => { throw new Error("native boom"); } });
    expect(await publishOSIndex(items)).toBe(0);
  });
  it("clears without throwing when there is nothing to clear", async () => {
    await expect(clearOSIndex()).resolves.toBeUndefined();
  });
});
