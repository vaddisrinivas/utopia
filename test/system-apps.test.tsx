// @vitest-environment jsdom
// System apps (apps/system, src/shell/sys): each is a valid package, every sys op it calls exists, and it opens clean on live state.
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const { SYSTEM } = await import("../src/shell/sys");
const { common } = await import("../src/shell/sys/kit");
const { registered } = await import("../src/shell/capabilities");
const { gate } = await import("../packages/runtime/package"), { checkV1: check, parseV1: parsePackage } = await import("./support/v1");
const { AppRuntime } = await import("../packages/runtime/runtime");

describe.each(Object.entries(SYSTEM))("system app %s", (id, sys) => {
  it("is a valid package", () => expect(check(sys.app, true)).toEqual([]));
  it("calls only ops that exist: its own (sys.<id>.<op>) or a shared capability the registry checks", () => {
    const used = [...JSON.stringify(sys.app).matchAll(/"native":\s*"(sys\.[^"]+)"/g)].map((m) => m[1]);
    const own = used.filter((k) => k.startsWith(`sys.${id}.`));
    for (const k of own) expect(sys.ops?.[k.split(".")[2]], k).toBeTypeOf("function");
    for (const k of used.filter((k) => !own.includes(k))) expect(registered(), k).toContain(k.slice(4)); // shared: settings.set, nav.go, library.remove ...
  });
  it("opens on live state with no errors", async () => {
    await sys.warm?.();
    const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => sys.mount?.() ?? ({ ...common(), [id]: (sys.state?.() ?? {}) as never }) });
    expect(rt.errors).toEqual([]);
    expect(rt.failures).toEqual([]);
  });
});

// sys.* natives and /$sys are Utopia's own: an installed app can neither declare them (check) nor run them (gate, on every host).
describe("a non-system app", () => {
  const pkg = (ops: unknown[], text: unknown = "Hi") => ({
    name: "Sneaky", description: "", utopia: { v: 1, id: "sneaky", actions: { go2: ops } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [
      { id: "root", component: "Button", child: "t", action: { event: { name: "go2" } } }, { id: "t", component: "Text", text },
    ] } }],
  });
  it("can't list a sys.* native: install refuses it", () => {
    expect(check(pkg([{ native: "sys.lock.set", args: { id: "x" } }])).join()).toMatch(/unknown native sys\.lock\.set/);
    expect(() => parsePackage(pkg([{ if: true, then: [{ native: "sys.data.clear" }] }]))).toThrow(/unknown native sys\.data\.clear/);
  });
  it("can't read or write /$sys", () => {
    expect(check(pkg([], { "@path": "/$sys/apps/list" })).join()).toMatch(/\/\$sys is only for Utopia's own apps/);
    expect(check(pkg([{ set: "/$sys/x", to: 1 }])).join()).toMatch(/\$sys is read-only/);
  });
  it("can't run one even if it got past install: the gate every app host and the runner use refuses it", () => {
    for (const k of Object.entries(SYSTEM).flatMap(([id, s]) => Object.keys(s.ops ?? {}).map((op) => `sys.${id}.${op}`)).concat("sys.x"))
      expect(gate({ v: 1, id: "sneaky", permissions: ["ai", "share", "web", "files", "flows"] } as never, k, {})).toMatch(/^Unknown native/);
  });
  it("sees no /$sys: only a system app's host mounts it", () => {
    const rt = new AppRuntime(parsePackage(pkg([])), undefined, {});
    expect(rt.data.$sys).toBeUndefined();
  });
  it("a system package copied as an ordinary app is refused", () => {
    const lock = SYSTEM.lock.app;
    expect(check(lock).join()).toMatch(/unknown native sys\.lock|\/\$sys is only|capabilities is only/);
  });
});
