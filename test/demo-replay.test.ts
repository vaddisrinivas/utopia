import { describe, expect, it, vi } from "vitest";

vi.mock("@utopia/core/ui", () => ({ toast: vi.fn() }));
vi.mock("@utopia/util/changes", () => ({ tell: vi.fn() }));
vi.mock("@utopia/device/device", () => ({ library: { get: () => ({}), keep: vi.fn(), save: vi.fn(), data: () => ({}) } }));
vi.mock("@utopia/runtime/demoData", () => ({ autoTrack: () => null, demoCount: () => 0, hasSeed: () => true, withoutDemo: (d: unknown) => d, withSample: (p: unknown) => p }));
vi.mock("@utopia/net/fetch", () => ({ netFetch: () => () => Promise.resolve({ ok: false }) }));

import { demoState, loadSample, startDemo, startFresh } from "../src/shell/demo";

describe("demo replay ends when sample data is chosen", () => {
  it("loadSample stops the playing replay (no leftover Skip overlay)", async () => {
    await startDemo("field_service");
    expect(demoState().playing).toBe("field_service");
    loadSample("field_service");
    expect(demoState().playing).toBe("");
  });
  it("startFresh stops the playing replay", async () => {
    await startDemo("field_service");
    startFresh("field_service");
    expect(demoState().playing).toBe("");
  });
});
