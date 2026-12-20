import { describe, expect, it } from "vitest";
import { noSetupPath } from "../packages/ai/deviceModel";
import { WEBLLM_SIZE_MB } from "../packages/ai/webllm";

describe("no-setup AI path", () => {
  it("uses the phone's own model with no download", () => {
    expect(noSetupPath({ native: true, webgpu: true })).toMatchObject({ path: "native", downloadMB: 0 });
  });
  it("falls back to the in-browser model and states its size", () => {
    const p = noSetupPath({ native: false, webgpu: true });
    expect(p).toMatchObject({ path: "webllm", downloadMB: WEBLLM_SIZE_MB });
    expect(p.limits.length).toBeGreaterThan(0);
  });
  it("says plainly when nothing runs", () => {
    const p = noSetupPath({ native: false, webgpu: false });
    expect(p.path).toBe("none");
    expect(p.limits.join(" ")).toMatch(/key or a server/);
  });
});
