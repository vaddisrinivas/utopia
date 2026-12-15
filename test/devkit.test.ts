import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { formatVersion, runCases, validate as validateFile, type WithCases } from "../scripts/devkit.mts";
import { v1to2 } from "../packages/spec/src/v1to2";
const validate = (v1: Record<string, unknown>) => validateFile(v1to2(v1)); // the dev kit checks files (spec 2); this test builds the runtime shape
import { LEVEL, type UtopiaPackage } from "../packages/runtime/package";

// A tiny but valid app: a counter with one button, used to drive the runner.
const app = (cases: WithCases = {}): UtopiaPackage & WithCases => ({
  name: "Counter",
  description: "test fixture",
  utopia: {
    v: 1,
    id: "counter",
    actions: { bump: [{ inc: "/count" }], setTo: [{ set: "/count", to: { "@path": "/$event/n" } }] },
  },
  messages: [
    {
      version: "1.0",
      createSurface: {
        surfaceId: "home",
        catalogId: "https://utopia.dev/catalog/v1",
        dataModel: { count: 0 },
        components: [
          { id: "root", component: "Column", children: ["b", "s"] },
          { id: "b", component: "Button", child: "bt", action: { event: { name: "bump", context: {} } } },
          { id: "bt", component: "Text", text: "+1" },
          { id: "s", component: "Button", child: "st", action: { event: { name: "setTo", context: { n: 5 } } } },
          { id: "st", component: "Text", text: "set 5" },
        ],
      },
    },
  ],
  ...cases,
}) as unknown as UtopiaPackage & WithCases;

describe("validate", () => {
  it("reports no errors for a good app", () => {
    expect(validate(app()).errors).toEqual([]);
  });
  it("reports errors and skips lint when check fails", () => {
    const r = validate({ name: "x", description: "y", messages: [{ version: "1.0" }], utopia: { v: 1 } });
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.warnings).toEqual([]);
  });
  it("does not warn about the top-level examples/tests keys", () => {
    const r = validate(app({ examples: [{ name: "e", data: {} }], tests: [] }));
    expect(r.warnings.filter((w) => /examples|tests/.test(w))).toEqual([]);
  });
});

describe("runCases", () => {
  it("passes an example that opens cleanly", async () => {
    const { results, failed } = await runCases(app({ examples: [{ name: "fresh" }, { name: "saved", data: { count: 7 } }] }));
    expect(failed).toBe(false);
    expect(results.map((r) => r.kind)).toEqual(["example", "example"]);
  });

  it("runs actions and checks expectations", async () => {
    const { results, failed } = await runCases(
      app({ tests: [{ name: "bump twice", run: ["bump", "bump"], expect: { "/count": 2 } }] }),
    );
    expect(failed).toBe(false);
    expect(results[0].ok).toBe(true);
  });

  it("reads the step event", async () => {
    const { failed } = await runCases(app({ tests: [{ name: "set", run: [{ action: "setTo", event: { n: 9 } }], expect: { "/count": 9 } }] }));
    expect(failed).toBe(false);
  });

  it("fails a test whose expectation is wrong and says what it got", async () => {
    const { results, failed } = await runCases(app({ tests: [{ name: "bad", run: ["bump"], expect: { "/count": 99 } }] }));
    expect(failed).toBe(true);
    expect(results[0].problems.join("\n")).toMatch(/expect \/count: got 1, want 99/);
  });

  it("starts a test from supplied saved data", async () => {
    const { failed } = await runCases(app({ tests: [{ name: "from10", data: { count: 10 }, run: ["bump"], expect: { "/count": 11 } }] }));
    expect(failed).toBe(false);
  });

  it("records a runtime failure (an action with no handler toasts, not throws; a bad op fails)", async () => {
    const { results } = await runCases(app({ tests: [{ name: "bad pointer", expect: { "bad pointer": 1 } }] }));
    expect(results[0].ok).toBe(false);
    expect(results[0].problems.join()).toMatch(/bad pointer/);
  });
});

describe("formatVersion", () => {
  it("surfaces the level and the file's needs/dataVersion", () => {
    const v = formatVersion(app());
    expect(v).toMatchObject({ format: "utopia-v1", level: LEVEL, needs: 0, dataVersion: 0 });
  });
  it("reads needs and dataVersion off the file", () => {
    const p = app();
    p.utopia.needs = 1;
    p.utopia.dataVersion = 3;
    expect(formatVersion(p)).toMatchObject({ needs: 1, dataVersion: 3 });
  });
  it("gives the level with no file", () => {
    expect(formatVersion(undefined)).toMatchObject({ level: LEVEL, needs: undefined });
  });
});
