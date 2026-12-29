// @vitest-environment jsdom
// The phone goes light or dark while Utopia is open: Utopia follows, but never by cutting off what someone is doing.
import { act, cleanup, renderHook } from "@testing-library/react";
import { Appearance, AppState, TextInput } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let running = false;
const reload = vi.fn(async () => undefined);
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false, reloadAppAsync: reload }));
vi.doMock("@utopia/runtime/runtime", () => ({ acting: () => running }));
vi.doMock("@utopia/native/updates", () => ({ endedWell: () => undefined }));
const cleared = vi.fn();
let saving: () => void = () => undefined;
vi.doMock("expo-linking", () => ({ clearInitialURL: cleared }));
vi.doMock("@utopia/util/typed", () => ({ saveUnsaved: async () => saving() }));
const { hold } = await import("@utopia/util/held");
const { useScheme } = await import("../src/shellui/useScheme.native"), { theme, THEME_KEY } = await import("@utopia/theme/theme");
const other = theme.mode === "dark" ? "light" : "dark";
let scheme: string, changed: () => void, state: () => void, typing: unknown;
const settle = () => act(() => vi.advanceTimersByTimeAsync(1000));
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); reload.mockClear(); cleared.mockClear(); saving = () => undefined; typing = null; scheme = theme.mode;
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true });
  vi.spyOn(Appearance, "getColorScheme").mockImplementation(() => scheme as never);
  vi.spyOn(Appearance, "addChangeListener").mockImplementation(((f: () => void) => ((changed = f), { remove: () => undefined })) as never);
  vi.spyOn(AppState, "addEventListener").mockImplementation(((_: string, f: () => void) => ((state = f), { remove: () => undefined })) as never);
  Object.assign(TextInput.State, { currentlyFocusedInput: () => typing });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it("starts again in the new colours on Home, and never on another page: once you are back", async () => {
  const v = renderHook(({ at }) => useScheme(at), { initialProps: { at: "/app/habits" } });
  scheme = other; changed(); await settle();
  expect(reload).not.toHaveBeenCalled(); // a half-filled form, an open sheet
  v.rerender({ at: "/" }); await settle();
  expect([reload.mock.calls.length, cleared.mock.calls.length]).toEqual([1, 1]); // and the link that started Utopia isn't opened a second time
});
it("stays as it is when the scheme only turned over and back, or a look was chosen in Settings", async () => {
  renderHook(() => useScheme("/"));
  scheme = other; changed(); scheme = theme.mode; changed(); await settle();
  localStorage.setItem(THEME_KEY, theme.mode); scheme = other; changed(); await settle();
  expect(reload).not.toHaveBeenCalled();
});
it("waits while someone types or an action runs, and changes on the next return", async () => {
  renderHook(() => useScheme("/"));
  typing = {}; scheme = other; changed(); await settle();
  expect(reload).not.toHaveBeenCalled();
  typing = null; running = true; state(); await settle();
  expect(reload).not.toHaveBeenCalled(); // an action is still running
  running = false; state(); await settle();
  expect(reload).toHaveBeenCalledTimes(1);
});
it("never ends a recording: it waits until the app lets go of it", async () => {
  renderHook(() => useScheme("/"));
  const done = hold("voice", "record", "microphone", () => undefined, true); // the action that began it ended at once
  scheme = other; changed(); await settle();
  expect(reload).not.toHaveBeenCalled();
  done(); state(); await settle();
  expect(reload).toHaveBeenCalledTimes(1);
});
it("looks again after saving, which can take seconds", async () => {
  renderHook(() => useScheme("/"));
  saving = () => { typing = {}; };
  scheme = other; changed(); await settle();
  expect([reload.mock.calls.length, cleared.mock.calls.length]).toEqual([0, 0]);
});
it("doesn't start over and over when the phone keeps saying something else than at the start", async () => {
  scheme = other;
  renderHook(() => useScheme("/")); await settle();
  cleanup(); renderHook(() => useScheme("/")); await settle();
  expect(reload).toHaveBeenCalledTimes(1);
});
