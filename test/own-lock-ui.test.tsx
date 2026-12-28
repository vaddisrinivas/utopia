// @vitest-environment jsdom
// An app's own lock at the edges of its screen: it shuts when the app is left, and what would carry its content out (CSV, a link with data, an older version, a page on Home) asks first or shows nothing.
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fresh } from "./dataloss/env";
import { parsePackage } from "@utopia/runtime/package";

const app = vi.hoisted(() => ({ change: [] as ((s: string) => void)[], blur: [] as (() => void)[] }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() }, usePathname: () => "/", useIsFocused: () => true, useFocusEffect: (f: () => void | (() => void)) => useEffect(() => { const off = f() as () => void; app.blur.push(off); return () => { app.blur = app.blur.filter((x) => x !== off); off(); }; }, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined }) }));
vi.doMock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { OS: "web" }, Alert: {}, Share: {}, Linking: {}, AppState: { addEventListener: (_: string, f: (s: string) => void) => (app.change.push(f), { remove: () => void (app.change = app.change.filter((x) => x !== f)) }) } }));
const sent = vi.fn(async () => true);
vi.doMock("@utopia/sync/files", async (orig) => ({ ...(await orig<object>()), sendFile: sent }));
const { library } = await import("@utopia/device/device");
const { rowsOf } = await import("@utopia/device/home");
const { useCover } = await import("@utopia/native/useCover");
const { voiceIndex } = await import("@utopia/device/voice");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { isShut, setOwnOpen } = await import("@utopia/runtime/shut");
const { shownFor } = await import("@utopia/native/deviceModule");
for (const f of ["library", "appsettings", "history"]) await import(`../src/shell/sys/${f}.ts`);
const { scope } = await import("../src/shell/capabilities");

const ID = "course-progress", pkg = parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))), list = Object.keys(pkg.utopia.lists!)[0];
const sys = scope(["library.qr", "library.export", "history.restore", "appsettings.option"], true);
const lock = (on: boolean) => library.save(ID, { ...library.data(ID), settings: { lock: on } } as never);
beforeEach(() => { fresh(); sent.mockClear(); setOwnOpen(ID, false); library.install(pkg); library.grant(ID); library.save(ID, { [list]: [{ id: "a", title: "Secret course" }] } as never); });

it("shuts in the background and when it is left, not under the Face ID sheet", () => {
  lock(true); setOwnOpen(ID, true);
  const make = () => new AppRuntime(pkg, library.data(ID) as never, { save: (d) => void library.save(ID, d) });
  let rt = make();
  const h = renderHook(() => useCover(ID, rt)), locked = () => (rt.data as { view: { locked: boolean } }).view.locked;
  rt = make(); h.rerender(); expect([isShut(ID), locked()]).toEqual([false, false]); // built again under the person's hands (a sync landed)
  act(() => app.change.forEach((f) => f("inactive"))); expect([isShut(ID), locked()]).toEqual([false, false]);
  act(() => app.change.forEach((f) => f("background"))); expect([isShut(ID), locked()]).toEqual([true, true]);
  act(() => rt.write("/$open", true)); expect(isShut(ID)).toBe(false);
  act(() => app.blur.forEach((f) => f())); expect([isShut(ID), locked()]).toEqual([true, true]);
  act(() => rt.write("/$open", true)); h.unmount(); expect(isShut(ID)).toBe(true);
});

it("a page on Home, voice and the lock screen say nothing of it", () => {
  const seen = () => [rowsOf(ID, list).length, voiceIndex([pkg]).apps.some((a) => a.id === ID), shownFor(ID)];
  expect(seen()).toEqual([1, true, null]);
  lock(true); expect(seen()).toEqual([0, false, pkg.name]);
});

it("CSV, a link with its data, an older version and the switch itself ask first", async () => {
  const at = () => library.history(ID)[0]?.at;
  await sys.run("library.export", { id: ID, list }); expect(sent).toHaveBeenCalledTimes(1);
  library.keep(ID, "test"); lock(true);
  await expect(sys.run("library.export", { id: ID, list })).rejects.toThrow(/set up|check/); expect(sent).toHaveBeenCalledTimes(1);
  await expect(sys.run("library.qr", { id: ID, data: true })).rejects.toThrow(/set up|check/);
  await expect(sys.run("appsettings.option", { path: "/settings/lock", v: false }, { id: ID })).rejects.toThrow(/set up|check/);
  expect(at()).toBeTruthy(); expect(JSON.stringify(await sys.run("history.restore", { at: at() }, { id: ID }))).toMatch(/set up|check/);
  expect((library.data(ID)!.settings as { lock: boolean }).lock).toBe(true);
});
