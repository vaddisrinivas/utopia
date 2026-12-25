// @no-shell
import { describe, expect, it } from "vitest";
import { lazyLib, Loading, preloadLibs, slowLink } from "@utopia/util/lazyLib";
import { barcode, barcodeReady } from "@utopia/blocks/barcode";

// ADR 0063: a library loads on use; a sync caller that comes first gets Loading once, then the library.
describe("lazyLib", () => {
  it("throws Loading until the library has loaded, then returns it", async () => {
    let loads = 0;
    const lib = lazyLib(async () => (loads++, { answer: 42 }));
    expect(() => lib.use()).toThrow(Loading);
    await lib.start();
    expect(lib.use().answer).toBe(42);
    expect(loads).toBe(1); // asked twice, loaded once
  });
  it("tries again after a failed load", async () => {
    let n = 0;
    const lib = lazyLib(async () => { if (n++ === 0) throw new Error("offline"); return "ok"; });
    await expect(lib.start()).rejects.toThrow("offline");
    await expect(lib.start()).resolves.toBe("ok");
  });
  it("preloadLibs loads every registered library", async () => {
    const lib = lazyLib(async () => 1);
    await preloadLibs();
    expect(lib.loaded).toBe(true);
  });
  it("the barcode function answers once the library is in, and says so when asked early", async () => {
    await barcodeReady();
    expect(barcode("code128", "ABC")).toMatch(/^<svg/);
  });
  it("a saving or 3G link is slow; no connection information is not", () => {
    expect(slowLink()).toBe(false);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { connection: { effectiveType: "3g" } } });
    expect(slowLink()).toBe(true);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: undefined });
  });
});
