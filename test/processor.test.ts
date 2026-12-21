import { describe, expect, it } from "vitest";
import home from "./fixtures/a2ui-home.json";
import {
  BASIC_CATALOG_ID,
  MessageProcessor,
  ROOT_SCOPE,
  basicCatalogSpec,
  evaluate,
  failingChecks,
  parseScreenFile,
  resolveAction,
  type EvalContext,
} from "@utopia/a2ui";

const v = "1.0" as const;
const create = (extra: Record<string, unknown> = {}) => ({
  version: v,
  createSurface: { surfaceId: "s1", catalogId: BASIC_CATALOG_ID, ...extra },
});
const newProcessor = () => new MessageProcessor({ catalogs: [basicCatalogSpec] });
const ctxFor = (data: unknown, extra: Partial<EvalContext> = {}): EvalContext => ({
  data,
  scope: ROOT_SCOPE,
  functions: basicCatalogSpec.functions,
  locale: "en-US",
  ...extra,
});

describe("MessageProcessor", () => {
  it("creates a surface with inline components and data model in one message", () => {
    const p = newProcessor();
    const errors = p.process(create({ dataModel: { name: "Ada" }, components: [{ id: "root", component: "Text", text: { "@path": "/name" } }] }));
    expect(errors).toEqual([]);
    const s = p.getSurface("s1")!;
    expect(s.data).toEqual({ name: "Ada" });
    expect(s.components.root.component).toBe("Text");
  });

  it("applies updateComponents and updateDataModel upserts, deletes and root replace", () => {
    const p = newProcessor();
    p.process([
      create(),
      { version: v, updateComponents: { surfaceId: "s1", components: [{ id: "root", component: "Column", children: [] }] } },
      { version: v, updateDataModel: { surfaceId: "s1", path: "/user/name", value: "Ada" } },
      { version: v, updateDataModel: { surfaceId: "s1", path: "/items/0", value: "x" } },
    ]);
    expect(p.getSurface("s1")!.data).toEqual({ user: { name: "Ada" }, items: ["x"] });
    p.process({ version: v, updateDataModel: { surfaceId: "s1", path: "/user/name", value: null } });
    expect(p.getSurface("s1")!.data).toEqual({ user: {}, items: ["x"] });
    p.process({ version: v, updateDataModel: { surfaceId: "s1", value: { fresh: true } } });
    expect(p.getSurface("s1")!.data).toEqual({ fresh: true });
  });

  it("decodes RFC 6901 escapes", () => {
    const p = newProcessor();
    p.process([create(), { version: v, updateDataModel: { surfaceId: "s1", path: "/a~1b/c~0d", value: 1 } }]);
    expect(p.getSurface("s1")!.data).toEqual({ "a/b": { "c~d": 1 } });
  });

  it("deletes surfaces and notifies subscribers", () => {
    const p = newProcessor();
    let calls = 0;
    p.subscribe(() => calls++);
    p.process(create());
    p.process({ version: v, deleteSurface: { surfaceId: "s1" } });
    expect(p.getSurface("s1")).toBeUndefined();
    expect(calls).toBe(2);
  });

  it.each([
    ["wrong version", { version: "v0.9", createSurface: { surfaceId: "s1" } }, "VALIDATION_FAILED"],
    ["two message types", { version: v, createSurface: { surfaceId: "a" }, deleteSurface: { surfaceId: "a" } }, "VALIDATION_FAILED"],
    ["theme on createSurface", create({ theme: { primaryColor: "#f00" } }), "VALIDATION_FAILED"],
    ["unknown catalog", { version: v, createSurface: { surfaceId: "s1", catalogId: "https://x/catalog" } }, "VALIDATION_FAILED"],
    ["update before create", { version: v, updateDataModel: { surfaceId: "nope", value: {} } }, "INTEGRITY_ERROR"],
    ["unsupported message", { version: v, callRendererFunction: {} }, "UNSUPPORTED_MESSAGE"],
  ])("rejects %s", (_name, message, code) => {
    const p = newProcessor();
    const [error] = p.process(message);
    expect(error.code).toBe(code);
  });

  it("rejects duplicate surfaces as INTEGRITY_ERROR", () => {
    const p = newProcessor();
    p.process(create());
    expect(p.process(create())[0]).toMatchObject({ code: "INTEGRITY_ERROR", surfaceId: "s1" });
  });

  it("rejects bad components atomically with a JSON pointer to the fault", () => {
    const p = newProcessor();
    p.process(create());
    const comps = (list: unknown[]) => ({ version: v, updateComponents: { surfaceId: "s1", components: list } });
    expect(p.process(comps([{ id: "root", component: "Text", text: "ok" }, { id: "user-card", component: "Text" }]))[0]).toMatchObject({
      code: "VALIDATION_FAILED",
      path: "/0/updateComponents/components/1/id",
    });
    expect(p.getSurface("s1")!.components.root).toBeUndefined();
    expect(p.process(comps([{ id: "x", component: "Marquee" }]))[0].message).toMatch(/not in catalog/);
    expect(p.process(comps([{ id: "x", component: "Text", "@theme": 1 }]))[0].message).toMatch(/envelope/);
    expect(p.process(comps([{ id: "x", component: "Text", text: { "@paht": "/a" } }]))[0].message).toMatch(/directive/);
    const polluted = JSON.parse('{"id":"y","component":"Text","text":{"__proto__":{"x":1}}}');
    expect(p.process(comps([polluted]))[0].message).toMatch(/Forbidden key/);
  });

  it("rejects unsafe data paths", () => {
    const p = newProcessor();
    p.process(create());
    expect(p.process({ version: v, updateDataModel: { surfaceId: "s1", path: "/__proto__/x", value: 1 } })[0].code).toBe("VALIDATION_FAILED");
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it("local setData writes are immutable and notify", () => {
    const p = newProcessor();
    p.process(create({ dataModel: { a: { b: 1 } } }));
    const before = p.getSurface("s1")!;
    expect(p.setData("s1", "/a/c", 2)).toBe(true);
    const after = p.getSurface("s1")!;
    expect(after).not.toBe(before);
    expect(before.data).toEqual({ a: { b: 1 } });
    expect(after.data).toEqual({ a: { b: 1, c: 2 } });
  });
});

describe("expressions", () => {
  const data = { user: { name: "Ada" }, n: 3, items: [{ name: "x" }, { name: "y" }] };

  it("resolves absolute and relative paths in collection scope", () => {
    const scope = { base: ["items", "1"], index: 1, parent: ROOT_SCOPE };
    expect(evaluate({ "@path": "name" }, ctxFor(data, { scope }))).toBe("y");
    expect(evaluate({ "@path": "/user/name" }, ctxFor(data, { scope }))).toBe("Ada");
  });

  it("formatString interpolates paths, functions, nested expressions and escapes", () => {
    const scope = { base: ["items", "0"], index: 0, parent: ROOT_SCOPE };
    const fmt = (value: string) => evaluate({ "@call": "formatString", args: { value } }, ctxFor({ ...data, date: "2026-12-06T10:00:00" }, { scope }));
    expect(fmt("Hi ${/user/name}, item ${name} #${@index(offset: 1)}")).toBe("Hi Ada, item x #1");
    expect(fmt("${formatDate(value: ${/date}, format: 'yyyy-MM-dd')}")).toBe("2026-12-06");
    expect(fmt("${formatNumber(value: 1234.5, decimals: 2)}")).toBe("1,234.50");
    expect(fmt("literal \\${/user/name}")).toBe("literal ${/user/name}");
    expect(fmt("${/items}")).toBe('[{"name":"x"},{"name":"y"}]');
  });

  it("supports validation and logic functions with spec coercion", () => {
    const ctx = ctxFor(data);
    expect(evaluate({ "@call": "required", args: { value: "" } }, ctx)).toMatchObject({ valid: false });
    expect(evaluate({ "@call": "email", args: { value: "a@b.co" } }, ctx)).toEqual({ valid: true });
    expect(
      evaluate({ "@call": "and", args: { values: [{ "@call": "required", args: { value: { "@path": "/user/name" } } }, "TRUE", 1] } }, ctx),
    ).toBe(true);
    expect(evaluate({ "@call": "not", args: { value: "hello" } }, ctx)).toBe(true);
    expect(evaluate({ "@call": "pluralize", args: { value: 1, one: "1 meal", other: "many" } }, ctx)).toBe("1 meal");
    expect(evaluate({ "@call": "formatCurrency", args: { value: 3.5, currency: "USD" } }, ctx)).toBe("$3.50");
  });

  it("applies the regex safety check", () => {
    const ctx = ctxFor({});
    expect(evaluate({ "@call": "regex", args: { value: "abc", pattern: "^[a-z]+$" } }, ctx)).toEqual({ valid: true });
    expect(() => evaluate({ "@call": "regex", args: { value: "aaa", pattern: "(a+)+$" } }, ctx)).toThrow(/nested/);
    expect(() => evaluate({ "@call": "regex", args: { value: "aa", pattern: "(\\w)\\1" } }, ctx)).toThrow(/dialect/);
  });

  it("blocks user-activation functions outside actions and @index outside templates", () => {
    const ctx = ctxFor({});
    expect(() => evaluate({ "@call": "openUrl", args: { url: "https://a2ui.org" } }, ctx)).toThrow(/user activation/);
    expect(() => evaluate({ "@call": "@index" }, ctx)).toThrow(/outside/);
    expect(() => evaluate({ "@call": "eval", args: {} }, ctx)).toThrow(/Unknown function/);
  });

  it("evaluates @checks with CheckRule message fallback", () => {
    const checks = [
      { condition: { "@call": "required", args: { value: { "@path": "/missing" } } }, message: "Need it" },
      { condition: { "@call": "not", args: { value: true } }, message: "Bool failed" },
      { condition: { "@path": "/user/name" } },
    ];
    const failures = failingChecks(checks, ctxFor(data));
    expect(failures.map((f) => f.message)).toEqual(["This field is required", "Bool failed", undefined]);
  });
});

describe("actions", () => {
  it("builds a spec action message with resolved context and userMessage", () => {
    const p = newProcessor();
    p.process(create({ sendDataModel: true, dataModel: { name: "Ada" } }));
    const surface = p.getSurface("s1")!;
    const result = resolveAction(
      { event: { name: "save", userMessage: { "@call": "formatString", args: { value: "Saved ${/name}" } }, context: { who: { "@path": "/name" }, n: 1 } } },
      { surface, componentId: "btn" },
      ctxFor(surface.data),
      () => new Date("2026-12-06T00:00:00Z"),
    );
    expect(result).toEqual({
      kind: "event",
      message: {
        version: "1.0",
        action: { name: "save", surfaceId: "s1", sourceComponentId: "btn", timestamp: "2026-12-06T00:00:00.000Z", userMessage: "Saved Ada", context: { who: "Ada", n: 1 } },
        metadata: { dataModel: { name: "Ada" } },
      },
    });
  });

  it("runs local functionCall actions with user activation", () => {
    const opened: string[] = [];
    const p = newProcessor();
    p.process(create());
    const result = resolveAction(
      { functionCall: { "@call": "openUrl", args: { url: "https://a2ui.org/" } } },
      { surface: p.getSurface("s1")!, componentId: "b" },
      ctxFor({}, { host: { openUrl: (u) => void opened.push(u) } }),
    );
    expect(result.kind).toBe("local");
    expect(opened).toEqual(["https://a2ui.org/"]);
  });
});

describe("screen files", () => {
  it("the demo home screen is a valid A2UI v1.0 screen file", () => {
    const screen = parseScreenFile(home);
    const p = newProcessor();
    expect(p.process(screen.messages)).toEqual([]);
    expect(p.surfaceIds()).toEqual(["demo_home"]);
    expect(p.getSurface("demo_home")!.components.root).toBeDefined();
  });
});
