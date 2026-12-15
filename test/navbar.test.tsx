// @vitest-environment jsdom
// Navigation as a system app (apps/system/nav.utopia.json, src/shell/sys/navbar.ts, src/shell/NavSlot.tsx): the places, where you are, and what the file declares by window class.
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), canDismiss: () => false };
vi.doMock("expo-router", () => ({ router }));
const { SYSTEM } = await import("../src/shell/sys");
const { allowed, heldApp } = await import("../src/shell/sys/navbar");
const nav = (await import("../apps/system/nav.utopia.json")).default;

type Tab = { href: string; tint: string; label: string };
const run = (op: string, args: object, path: string) => (SYSTEM.navbar.ops![op] as (a: object, p: object) => unknown)(args, { path });

describe("navigation as a system app", () => {
  it("declares by window class where each part shows", () => {
    expect(nav.utopia.data.layout).toEqual({ side: { from: "medium" }, bottom: { to: "compact" } });
  });
  it("the phone's bar: five places, the one you are on lit", () => {
    const [bar] = (SYSTEM.navbar.state!({ part: "bottom", path: "/inbox" }) as { bottom: { tabs: Tab[] }[]; side: unknown[] }).bottom;
    expect(bar.tabs.map((t) => t.href)).toEqual(["/", "/find", "/inbox", "/discover", "/settings"]);
    expect(bar.tabs.map((t) => t.tint)).toEqual(["muted", "muted", "accent", "muted", "muted"]);
  });
  it("the sidebar: search, home, the apps, and the last three places", () => {
    const { side, bottom } = SYSTEM.navbar.state!({ part: "side", path: "/settings" }) as { side: { find: { label: string }; homeOn: boolean; places: Tab[] }[]; bottom: unknown[] };
    expect(bottom).toEqual([]);
    expect(side[0].homeOn).toBe(false);
    expect(side[0].places.map((p) => p.href)).toEqual(["/inbox", "/discover", "/settings"]);
    expect(side[0].places[2].tint).toBe("accent");
  });
  it("the bar shows only on the top places; the sidebar anywhere (not in a locked or one-app Utopia, not on a TV)", () => {
    expect(allowed("/inbox")).toEqual({ side: true, bottom: true });
    expect(allowed("/app/habits")).toEqual({ side: true, bottom: false });
  });
  it("a press opens its route: an app swaps the app on screen, a place pushes, the one you are on does nothing; a hold opens its menu", () => {
    run("open", { href: "/app/b" }, "/app/a"); run("open", { href: "/inbox" }, "/app/a"); run("open", { href: "/inbox" }, "/inbox"); run("tab", { href: "/find" }, "/");
    expect(router.replace.mock.calls).toEqual([["/app/b"], ["/find"]]);
    expect(router.push.mock.calls).toEqual([["/inbox"]]);
    const n = heldApp().n; run("hold", { id: "habits" }, "/");
    expect(heldApp()).toEqual({ id: "habits", n: n + 1 });
  });
});
