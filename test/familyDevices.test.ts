// @no-shell
// Every family x every device class (FAM1, ADR 0089): declared or derived, never an unexplained gap; compiled variants pass the device lints.
import { readFileSync } from "node:fs";
import Ajv from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { matrix, table } from "../scripts/device-coverage.mjs";
import { CLASSES, devices, lint, resolve } from "../scripts/lib/familyDevices.mjs";

const d = devices(), m = matrix();
const app = (over: Record<string, unknown> = {}, shortcuts = [{ action: "add" }]) => ({ messages: [], utopia: { actions: { add: {} }, contributes: { widget: [{ kind: "list", max: 5 }, { label: "n", value: "/x" }], shortcuts, ...over } } });

describe("family device matrix", () => {
  it("devices.json follows its schema", () => {
    const ok = new Ajv({ strict: false }).compile(JSON.parse(readFileSync("catalog/families/devices.schema.json", "utf8")));
    expect(ok(d), JSON.stringify(ok.errors)).toBe(true);
  });
  it("covers every family x class and none is an unexplained gap", () => {
    expect(m.rows.length).toBeGreaterThanOrEqual(20);
    for (const r of m.rows) expect(r.cells.map((c) => c.cls)).toEqual([...CLASSES]);
    expect(m.rows.flatMap((r) => r.cells.filter((c) => c.status === "gap").map((c) => `${r.family} x ${c.cls}: ${c.why}`))).toEqual([]);
  });
  it("every unsupported pair carries a reason, and declarations name a real family", () => {
    const fams = m.rows.map((r) => r.family);
    for (const [f, o] of Object.entries(d.families)) { expect(fams).toContain(f); for (const x of Object.values(o)) if (x.how === "unsupported") expect(x.reason!.length).toBeGreaterThan(7); }
  });
  it("compiled variants pass the device lints", () => expect(m.problems).toEqual([]));
  it("catalog/families/devices.md is current", () => expect(readFileSync("catalog/families/devices.md", "utf8")).toBe(table(m)));
  it("a family without a glance part is a gap on watch and car until it declares", () => {
    const r = resolve(d, "game", "watch"); expect(r.status).toBe("override");
    expect(resolve({ ...d, families: {} }, "game", "watch").status).toBe("gap");
    expect(resolve({ ...d, families: {} }, "tasks", "watch").status).toBe("derived");
  });
});
describe("device lints bite", () => {
  it("passes a glanceable app", () => expect(lint(d, app(), "derived", "car")).toEqual([]));
  it("hover-only and small targets fail everywhere", () => {
    const a = { ...app(), messages: [{ c: { id: "b", action: {}, height: 30, onHover: {} } }] };
    expect(lint(d, a, "supported", "phone").join()).toMatch(/hover-only/);
    expect(lint(d, a, "derived", "tv").join()).toMatch(/target under 48dp/);
  });
  it("a car glance over its item limit, a missing voice action or a bad widget kind fail", () => {
    expect(lint(d, app({ widget: [{ kind: "list", max: 9 }] }), "derived", "car").join()).toMatch(/max 9 over 6/);
    expect(lint(d, app({}, []), "derived", "watch").join()).toMatch(/no voice-able action/);
    expect(lint(d, app({ widget: [{ kind: "map" }] }), "derived", "watch").join()).toMatch(/kind map/);
  });
  it("an unsupported pair is not linted", () => expect(lint(d, app({ widget: [] }, []), "unsupported", "car")).toEqual([]));
});
describe("apps say what will not work (FAM2)", () => {
  it("notOn lists the unsupported classes of a family with reasons; plain families list none", async () => {
    const { notOnOf } = await import("../scripts/spec-build.mjs");
    expect(Object.keys(notOnOf("game"))).toEqual(["car"]);
    expect(Object.keys(notOnOf("ar"))).toEqual(["watch", "tv", "car"]);
    expect(notOnOf("tasks")).toEqual({});
  });
  it("targets.notOn validates and car is a device", async () => {
    const { targetProblems } = await import("@utopia/spec/src/format");
    expect(targetProblems({ devices: ["car"], notOn: { watch: "too small" } })).toEqual([]);
    expect(targetProblems({ notOn: { fridge: "x" } }).join()).toMatch(/fridge/);
    expect(targetProblems({ notOn: { watch: 3 } }).join()).toMatch(/say why/);
  });
  it("the Discover line names the devices", async () => {
    vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
    const { notOnLine } = await import("@utopia/runtime/targets");
    expect(notOnLine({ notOn: { watch: "a", car: "b" } })).toMatch(/watch and car/);
    expect(notOnLine({})).toBe("");
  });
});
