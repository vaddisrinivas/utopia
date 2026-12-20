// WR2: the K02 usage-count rows, K06 large-controls button and K07 blank-relay Start are reachable from the real system app files.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = (id: string) => JSON.parse(readFileSync(`apps/system/${id}.utopia.json`, "utf8"));
const comps = (a: any): any[] => a.messages[0].createSurface.components;
/** Every native op a Button in the surface fires: event name -> action -> native op name. */
const wired = (id: string) => {
  const a = app(id);
  const out: string[] = [];
  for (const c of comps(a)) {
    const ev = c.action?.event?.name;
    if (ev) for (const s of a.utopia.actions[ev] ?? []) out.push(s.name);
  }
  return out;
};

describe("WR2 wiring", () => {
  it("privacy buttons fire the three usage-count ops, on the first screen (FX4)", () => {
    expect(wired("privacy")).toEqual(expect.arrayContaining(["sys.privacy.metricsToggle", "sys.privacy.copyMetrics", "sys.privacy.clearMetrics"]));
    expect(comps(app("privacy")).find((c) => c.id === "root").children).toContain("metricsRow");
  });
  it("accessibility has a one-tap large-controls button, listed first", () => {
    expect(wired("accessibility")).toContain("sys.accessibility.large");
    expect(comps(app("accessibility"))[0].children[0]).toBe("largeBtn");
  });
  it("People Start sharing sends a blank relay and the field says it is optional", () => {
    const a = app("appsettings");
    expect(a.utopia.actions.start[0].args.relay).toEqual({ "@path": "/relay" });
    expect(a.messages[0].createSurface.dataModel.relay).toBe("");
    expect(comps(a).find((c) => c.id === "relay").placeholder).toMatch(/optional/i);
  });
});
