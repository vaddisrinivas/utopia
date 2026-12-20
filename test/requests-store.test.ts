// @vitest-environment jsdom
// K18 wiring: a request is stored, listed on the Requests screen, and the creator accepts or declines it with nothing lost.
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
const { SYSTEM } = await import("../src/shell/sys");
const { addRequest } = await import("../src/shell/sys/requests");
const { common } = await import("../src/shell/sys/kit");
const { parsePackage } = await import("../packages/runtime/package");
const { AppRuntime } = await import("../packages/runtime/runtime");
const { library } = await import("../packages/device/device");
const { ask } = await import("../packages/sync/requests");

type R = { id: string; title: string; sub: string }[];
const screen = () => {
  const sys = SYSTEM.requests, state = () => sys.state!({}) as unknown as Record<string, R>;
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => ({ ...common(), requests: state() as never }), native: async (k, a) => sys.ops![k.split(".")[2]]((a ?? {}) as never, {}) });
  return { state, act: (name: string, context = {}) => rt.onAction({ action: { name, context } } as never) };
};
const mk = (id: string, to: string) => ask({ id, app: "board", record: "t1", from: "Raj", at: 1, base: { title: "Plan" }, change: { title: to } });
beforeEach(() => { globalThis.localStorage.clear(); library.save("board", { tasks: [{ id: "t1", title: "Plan" }] } as never); });

it("lists a stored request once, accept applies it to the record, decline keeps it listed as decided", async () => {
  addRequest(mk("a", "Plan v2")); addRequest(mk("a", "Plan v2")); addRequest(mk("b", "Other"));
  const s = screen();
  expect(s.state().open.map((r) => r.id)).toEqual(["a", "b"]);
  await s.act("accept", { id: "a" });
  expect(library.data("board")).toMatchObject({ tasks: [{ id: "t1", title: "Plan v2" }] });
  await s.act("decline", { id: "b" });
  expect(s.state().open).toHaveLength(0);
  expect(s.state().done).toHaveLength(2); // nothing deleted
});
it("a record edited since the ask is not overwritten: the request stays open as a conflict", async () => {
  addRequest(mk("a", "Plan v2"));
  library.save("board", { tasks: [{ id: "t1", title: "Plan, edited" }] } as never);
  await screen().act("accept", { id: "a" });
  expect(library.data("board")).toMatchObject({ tasks: [{ title: "Plan, edited" }] });
  expect(screen().state().open[0].sub).toContain("changed since");
});
