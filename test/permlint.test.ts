import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asksMore, lint, neededPerms, type UtopiaPackage } from "../src/utopia/package";

const app = (utopia: Record<string, unknown>, actions: Record<string, unknown[]> = {}) =>
  ({ name: "P", description: "", utopia: { v: 1, id: "p", actions, ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as unknown as UtopiaPackage;
const unused = (p: UtopiaPackage) => lint(p).filter((w) => w.includes("no op needs it"));

describe("unused permissions", () => {
  it("lint flags a permission no op needs, and none that is used", () => {
    const p = app({ permissions: ["share", "camera", "ai", "web", "flows"], hosts: ["example.com"] }, { go: [{ native: "share", args: "x" }] });
    expect(unused(p)).toEqual(["permission camera: no op needs it; remove it", "permission ai: no op needs it; remove it"]);
    expect([...neededPerms(p)].sort()).toEqual(["share", "web"]); // hosts count as web; flows is exempt
  });
  it("finds use inside nested ops, ask and openUrl", () => {
    const p = app({ permissions: ["ai", "web", "location"] }, { go: [{ if: true, then: [{ each: "/x", do: [{ ask: "q", into: "/a" }, { native: "openUrl", args: "https://example.com" }] }] }] });
    expect(unused(p)).toEqual(["permission location: no op needs it; remove it"]);
  });
  it("every app in apps/ asks for nothing it doesn't use", () => {
    for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) expect(unused(JSON.parse(readFileSync(`apps/${f}`, "utf8"))), f).toEqual([]);
  });
});

describe("auto-update", () => {
  const old = { permissions: ["share", "camera"], hosts: ["a.com"], uses: ["food/meals"] } as never;
  it("applies on its own when the update asks for less or the same", () => {
    expect(asksMore(old, old)).toBe(false);
    expect(asksMore(old, { permissions: ["share"], hosts: [], uses: [] } as never)).toBe(false);
    expect(asksMore(old, { permissions: ["camera", "share"], hosts: ["a.com"], uses: ["food/meals"] } as never)).toBe(false); // order doesn't matter
  });
  it("waits when it asks for more of anything", () => {
    expect(asksMore(old, { permissions: ["share", "camera", "location"], hosts: ["a.com"] } as never)).toBe(true);
    expect(asksMore(old, { hosts: ["a.com", "b.com"] } as never)).toBe(true);
    expect(asksMore(old, { uses: ["food/meals", "money/bills"] } as never)).toBe(true);
    expect(asksMore({}, { permissions: ["share"] } as never)).toBe(true);
  });
  it("swapping one permission for another still waits", () => {
    expect(asksMore(old, { permissions: ["share", "location"] } as never)).toBe(true);
  });
});
