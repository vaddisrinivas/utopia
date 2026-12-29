// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import Module from "node:module";
import { AccessibilityInfo, Platform } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, requireNativeView: () => () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false })); // the iOS renderer path reaches expo-clipboard, which asks expo for a native view

// The native picker, mocked: records its props so a test can answer it.
const picked = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
// The renderer loads it with require() (Metro needs that), which vi.mock doesn't see: hook Node's loader.
const M = Module as unknown as { _load: (r: string, ...a: unknown[]) => unknown };
const load = M._load;
M._load = (r, ...a) => (r === "@react-native-community/datetimepicker" ? { default: (p: Record<string, unknown>) => ((picked.props = p), null) } : load.call(Module, r, ...a));

afterEach(() => { cleanup(); Platform.OS = "web"; picked.props = null; vi.resetModules(); });

async function mount(components: unknown[], data: Record<string, unknown> = {}) {
  const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: data } }]);
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
  return processor;
}
const field = (variant?: string) => [{ id: "root", component: "TextField", label: "F", value: { "@path": "/v" }, ...(variant && { variant }) }];
const input = () => screen.getByLabelText("F") as HTMLInputElement;

describe("TextField variants (web DOM attributes)", () => {
  const cases: [string, Record<string, string | null>][] = [
    ["email", { type: "email", inputmode: "email", autocomplete: "email", autocapitalize: "none" }],
    ["phone", { type: "tel", inputmode: "tel", autocomplete: "tel", autocapitalize: "none" }],
    ["url", { type: "url", inputmode: "url", autocapitalize: "none" }],
    ["code", { inputmode: "numeric", autocomplete: "one-time-code", autocapitalize: "none" }],
    ["shortText", { inputmode: null, autocomplete: "on" }],
    ["nonsense", { inputmode: null, autocomplete: "on" }],
  ];
  for (const [variant, attrs] of cases)
    it(variant, async () => {
      await mount(field(variant), { v: "" });
      for (const [k, v] of Object.entries(attrs)) expect(input().getAttribute(k), k).toBe(v);
    });
});

describe("TextField variant props per platform", () => {
  for (const [os, otp] of [["ios", "one-time-code"], ["android", "sms-otp"]] as const)
    it(os, async () => {
      Platform.OS = os;
      Object.assign(AccessibilityInfo, { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }); // react-native-web has neither; panel.tsx asks both on iOS
      const { FIELD_PROPS } = await import("@utopia/kit/catalog/basicCatalog");
      expect(FIELD_PROPS.code).toMatchObject({ keyboardType: "number-pad", autoComplete: otp, textContentType: "oneTimeCode", autoCapitalize: "none" });
      expect(FIELD_PROPS.email).toMatchObject({ keyboardType: "email-address", autoComplete: "email", textContentType: "emailAddress", autoCapitalize: "none" });
      expect(FIELD_PROPS.phone).toMatchObject({ keyboardType: "phone-pad", autoComplete: "tel", textContentType: "telephoneNumber" });
      expect(FIELD_PROPS.url).toMatchObject({ keyboardType: "url", textContentType: "URL", autoCapitalize: "none" });
    });
});

it("lint warns about an unknown TextField variant, not a known one", () => {
  const pkg = (variant: string) => ({ utopia: { id: "x", name: "X" }, messages: [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: field(variant) } }] }) as unknown as UtopiaPackage;
  expect(lint(pkg("emial")).some((w) => /unknown variant "emial"/.test(w))).toBe(true);
  expect(lint(pkg("email")).some((w) => /unknown variant/.test(w))).toBe(false);
});

describe("DateTimeInput on Android", () => {
  const dt = (extra = {}) => [{ id: "root", component: "DateTimeInput", label: "When", value: { "@path": "/when" }, enableDate: true, enableTime: true, ...extra }];
  const answer = (d: Date) => act(() => (picked.props!.onChange as (e: unknown, d: Date) => void)({ type: "set" }, d));
  const when = (p: MessageProcessor) => p.getSurface("s")!.data.when;

  it("shows Today/Tomorrow/Next week chips only with quick", async () => {
    Platform.OS = "android";
    await mount(dt({ enableTime: false, quick: true }), { when: "" });
    expect(screen.queryByText("Tomorrow")).not.toBeNull();
    cleanup();
    await mount(dt({ enableTime: false, quick: false }), { when: "" });
    expect(screen.queryByText("Tomorrow")).toBeNull();
  });

  it("chips are off unless `quick` is set, whatever the label says", async () => {
    Platform.OS = "android";
    await mount(dt({ label: "Date", enableTime: false }), { when: "" });
    expect(screen.queryByText("Tomorrow")).toBeNull();
    cleanup();
    await mount(dt({ label: "Date", enableTime: false, quick: true }), { when: "" });
    expect(screen.queryByText("Tomorrow")).not.toBeNull();
    cleanup();
    await mount(dt({ label: "Due date", enableTime: false }), { when: "" });
    expect(screen.queryByText("Tomorrow")).toBeNull();
  });

  it("asks for the date, then the time, and writes both", async () => {
    Platform.OS = "android";
    const processor = await mount(dt(), { when: "" });
    fireEvent.click(screen.getByLabelText("When"));
    expect(picked.props?.mode).toBe("date");
    await answer(new Date(2031, 4, 17, 9, 0));
    expect(when(processor)).toBe(""); // nothing written until the time is set
    expect(picked.props?.mode).toBe("time");
    await answer(new Date(2031, 4, 17, 14, 35));
    expect(when(processor)).toBe("2031-05-17T14:35");
  });

  it("writes nothing when the time picker is dismissed", async () => {
    Platform.OS = "android";
    const processor = await mount(dt(), { when: "" });
    fireEvent.click(screen.getByLabelText("When"));
    await answer(new Date(2031, 4, 17));
    await act(() => (picked.props!.onChange as (e: unknown) => void)({ type: "dismissed" }));
    expect(when(processor)).toBe("");
  });

  it("date-only stays one step", async () => {
    Platform.OS = "android";
    const processor = await mount(dt({ enableTime: false }), { when: "" });
    fireEvent.click(screen.getByLabelText("When"));
    expect(picked.props?.mode).toBe("date");
    await answer(new Date(2031, 4, 17, 12));
    expect(when(processor)).toBe("2031-05-17");
  });
});

it("DateTimeInput shows a bare day as that day here, and Tomorrow is the next day also when the clocks change", async () => {
  const was = process.env.TZ, dt = (extra: object) => [{ id: "root", component: "DateTimeInput", label: "When", value: { "@path": "/when" }, enableDate: true, ...extra }];
  process.env.TZ = "America/New_York";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T04:30:00Z") }); // 00:30 on a day of 25 hours
  try {
    await mount(dt({ enableTime: true }), { when: "2026-12-28" });
    expect(screen.queryByText(/Dec 28/)).not.toBeNull();
    cleanup();
    const p = await mount(dt({ quick: true }), { when: "" });
    await act(async () => void fireEvent.click(screen.getByText("Tomorrow")));
    expect(p.getSurface("s")!.data.when).toBe("2026-11-02");
  } finally { vi.useRealTimers(); if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
