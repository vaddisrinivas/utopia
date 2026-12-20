// @vitest-environment jsdom
// Settings › Apps, Privacy and Backup as system apps: a clear or remove asks first and offers Undo; switches, revoke and logs act.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const said: [string, (() => void) | undefined][] = [];
vi.doMock("../src/renderer/ui", () => ({ toast: (m: string, u?: () => void) => said.push([m, u]) }));
vi.doMock("../packages/runtime/oauth", () => ({ signIn: vi.fn(), redirectUri: () => "" })); // Backup's cloud sign-in
const { router } = await import("expo-router");
const { privacy } = await import("../src/shell/sys/privacy");
const { backup } = await import("../src/shell/sys/backup");
const { common } = await import("../src/shell/sys/kit");
const { library } = await import("../packages/device/device");
const { perms } = await import("../packages/runtime/perms");
const { check, parsePackage } = await import("../packages/runtime/package");
const { AppRuntime } = await import("../packages/runtime/runtime");
type S = typeof privacy;

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
/** A headless system app: events run its ops, as SysApp does. */
const open = (id: string, sys: S) => {
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, {
    sys: () => sys.mount!(),
    native: async (kind, args) => { try { return await sys.run!(kind.slice(4), (args ?? {}) as Record<string, unknown>); } finally { rt.relink(); } },
  });
  return { rt, sys: () => rt.data.$sys as Record<string, any>, press: (name: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
};

beforeEach(() => (localStorage.clear(), (said.length = 0)));

describe("system apps: privacy, backup", () => {
  it("are valid packages", () => [privacy, backup].forEach((s) => expect(check(s.app, true)).toEqual([])));

  it("Privacy: relock cycles; a row summarises an app and opens its Permissions; the switches live on the app's page", async () => {
    const pkg = load("habits");
    library.install({ ...pkg, utopia: { ...pkg.utopia, permissions: ["camera"] } });
    library.grant("habits");
    const a = open("privacy", privacy);
    expect(a.sys().privacy.relock).toBe("5 min");
    await a.press("relock");
    expect(a.sys().privacy.relock).toBe("15 min");
    expect(a.sys().privacy.list[0]).toMatchObject({ id: "habits", sub: "camera" }); // nothing is "not allowed": an app you have not opened waits for your OK
    expect(a.sys().privacy.list[0].perms).toBeUndefined(); // read-only: no switch here
    await a.press("open", { id: "habits" });
    expect(router.push).toHaveBeenCalledWith("/app/habits/settings?section=permissions");
    expect(perms.isDenied("habits", "camera")).toBe(false);
    expect(Object.keys(privacy.ops!).sort()).toEqual(["clearMetrics", "copyAudit", "copyEgress", "copyMetrics", "copyShares", "deleteMine", "exportMine", "forgetAll", "metricsToggle", "relock"]);
  });

  it("Privacy: no calls yet; Clear all call logs shows only with a log", () => {
    library.install(load("habits"));
    const p = open("privacy", privacy);
    expect(p.sys().privacy.list[0].detail).toEqual([]); // no calls, no use: one short line or none
    expect(p.sys().privacy.any).toEqual([]);
  });

  it("Privacy: delete everything removes the apps to the trash and Undo brings them back", async () => {
    library.install(load("habits"));
    said.length = 0;
    await open("privacy", privacy).press("deleteMine");
    expect(library.ids()).toEqual([]);
    expect(library.trash().length).toBeGreaterThan(0); // 30 days in Removed apps, not gone
    said.at(-1)![1]!();
    expect(library.ids()).toContain("habits");
  });

  it("Privacy: the sharing audit lists shared apps", async () => {
    const { sharesCsv } = await import("../src/shell/sys/privacy");
    expect(sharesCsv().split("\n")[0]).toBe("app,role,people");
  });

  it("Backup: nothing picked shows no choices", () => {
    expect(open("backup", backup).sys().backup.file).toEqual([]);
  });
});
