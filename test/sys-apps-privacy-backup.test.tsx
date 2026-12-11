// @vitest-environment jsdom
// Settings › Apps, Privacy and Backup as system apps: a clear or remove asks first and offers Undo; switches, revoke and logs act.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const said: [string, (() => void) | undefined][] = [];
vi.doMock("../src/renderer/ui", () => ({ toast: (m: string, u?: () => void) => said.push([m, u]) }));
vi.doMock("../src/utopia/oauth", () => ({ signIn: vi.fn(), redirectUri: () => "" })); // Backup's cloud sign-in
const { apps } = await import("../src/shell/sys/apps");
const { privacy } = await import("../src/shell/sys/privacy");
const { backup } = await import("../src/shell/sys/backup");
const { common } = await import("../src/shell/sys/kit");
const { library } = await import("../src/utopia/device");
const { perms } = await import("../src/utopia/perms");
const { check, parsePackage } = await import("../src/utopia/package");
const { AppRuntime } = await import("../src/utopia/runtime");
type S = typeof apps;

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
/** A headless system app: events run its ops, as SysApp does. */
const open = (id: string, sys: S) => {
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, {
    sys: () => ({ ...common(), [id]: sys.state?.() as never }),
    native: async (kind, args) => { try { return await sys.ops![kind.split(".")[2]]((args ?? {}) as Record<string, unknown>); } finally { rt.relink(); } },
  });
  return { rt, sys: () => rt.data.$sys as Record<string, any>, press: (name: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
};

beforeEach(() => (localStorage.clear(), (said.length = 0)));

describe("system apps: apps, privacy, backup", () => {
  it("are valid packages", () => [apps, privacy, backup].forEach((s) => expect(check(s.app, true)).toEqual([])));

  it("Apps: Clear data asks, then clears with Undo; Remove asks, then removes with Undo", async () => {
    library.install(load("habits"));
    library.save("habits", { habits: [{ id: "a", name: "Run" }] });
    const a = open("apps", apps), row = () => a.sys().apps.list[0];
    expect(row().clearA11y).toBe("Clear Habits's data");
    await a.press("ask", { id: "habits", kind: "clear" });
    expect(row().ask[0]).toMatchObject({ title: "Clear Habits's data?", yes: "Clear data" });
    await a.press("cancel");
    expect(row().ask).toEqual([]);
    await a.press("ask", { id: "habits", kind: "clear" });
    await a.press("yes");
    expect(library.data("habits")?.habits).toBeUndefined();
    expect(said[0][0]).toBe("Cleared Habits's data");
    said[0][1]!();
    expect(library.data("habits")).toEqual({ habits: [{ id: "a", name: "Run" }] });
    await a.press("ask", { id: "habits", kind: "remove" });
    expect(row().ask[0].title).toBe("Remove Habits?");
    await a.press("yes");
    expect(library.get("habits")).toBeFalsy();
    expect(a.sys().apps.empty).toHaveLength(1);
    said[1][1]!();
    expect(library.get("habits")).toBeTruthy();
  });

  it("Privacy: relock cycles, a permission switch turns off, Revoke takes consent", async () => {
    const pkg = load("habits");
    library.install({ ...pkg, utopia: { ...pkg.utopia, permissions: ["camera"] } });
    library.grant("habits");
    const a = open("privacy", privacy);
    expect(a.sys().privacy.relock).toBe("5 min");
    await a.press("relock");
    expect(a.sys().privacy.relock).toBe("15 min");
    const p = a.sys().privacy.list[0].perms[0];
    expect(p).toMatchObject({ label: "Habits can use the camera", on: true });
    await a.press("allow", p);
    expect(perms.isDenied("habits", "camera")).toBe(true);
    expect(a.sys().privacy.list[0].revoke).toHaveLength(1);
    await a.press("revoke", { id: "habits" });
    expect(library.granted("habits")).toBe(false);
  });

  it("Privacy: no calls yet; Clear all call logs shows only with a log", () => {
    library.install(load("habits"));
    const p = open("privacy", privacy);
    expect(p.sys().privacy.list[0].none).toHaveLength(1);
    expect(p.sys().privacy.any).toEqual([]);
  });

  it("Backup: nothing picked shows no choices", () => {
    expect(open("backup", backup).sys().backup.file).toEqual([]);
  });
});
