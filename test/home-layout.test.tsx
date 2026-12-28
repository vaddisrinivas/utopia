// @vitest-environment jsdom
// Home (ADR 0097, lane HOME1): one body for every width. A search box (phone) and one Add entry at the top, then Pinned, Recent, Coming up,
// the apps' own Today cards and the grid of apps. Each installed app shows once (pinned, else recent, else grid, else its folder).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import "@utopia/tools/register";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null }, useFocusEffect: (f: () => void) => useEffect(() => f(), [f]) }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });

const { library } = await import("@utopia/device/device");
const { SysApp } = await import("../src/shell/sys");
const { scope } = await import("../src/shell/capabilities");

type Row = { id: string; fav: boolean; recent: boolean; loose: boolean; archived: boolean; here: boolean };
const files = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort();
/** Apps with a name of their own (not a word Home itself shows), parsed once. */
const pool = (() => {
  const seen = new Set(["Games", "Pinned", "Recent", "Apps", "Today", "Home", "Search", "Settings", "Inbox"]), out: ReturnType<typeof parsePackage>[] = [];
  for (const f of files) {
    if (out.length >= 60) break;
    try { const p = parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8"))); if (!seen.has(p.name)) (seen.add(p.name), out.push(p)); } catch { /* an app file that does not load is not Home's concern */ }
  }
  return out;
})();

const setWidth = (w: number) => { Object.defineProperty(window, "innerWidth", { configurable: true, value: w }); window.dispatchEvent(new Event("resize")); };
beforeEach(() => { disk.clear(); push.mockClear(); });
afterEach(() => { cleanup(); library.ids().forEach((id) => library.remove(id)); });

describe.each([[390, 844], [1280, 800]])("Home at %ix%i", (width) => {
  describe.each([0, 5, 60])("with %i apps", (n) => {
    it("renders without errors, has Add (and search on a phone), and shows every app once", async () => {
      setWidth(width);
      const apps = pool.slice(0, n);
      apps.forEach((p) => library.install(p));
      apps.slice(0, 3).forEach((p, i) => library.opened(p.utopia.id, Date.now() - i * 1000)); // three used: they are the Recent ones
      const errors: unknown[] = [];
      const spy = vi.spyOn(console, "error").mockImplementation((...a) => void errors.push(a));
      await act(async () => void render(<SysApp id="start" />));
      expect(await screen.findByRole("button", { name: "Get more apps" })).toBeTruthy();
      expect(screen.queryAllByRole("button", { name: "Get more apps" })).toHaveLength(1);
      if (width < 600) expect(screen.getAllByRole("button", { name: /^Search, ask or make$/ })).toHaveLength(1);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Get more apps" })));
      expect(push).toHaveBeenCalledWith("/discover");
      // the data Home draws from: each shown app is in exactly one place
      const state = scope(["apps", "folders"], true).state() as unknown as { apps: Row[]; folders: { apps: { id: string }[] }[] }, rows = state.apps;
      const inFolder = new Set(state.folders.flatMap((f) => f.apps.map((a) => a.id)));
      for (const r of rows.filter((x) => !x.archived)) {
        const places = [r.fav, r.recent, r.loose && !r.fav && !r.recent, inFolder.has(r.id)].filter(Boolean).length;
        expect(places, r.id).toBe(1);
      }
      // and on screen: a loose app's name is drawn once; one already on Home (its card, or the sidebar, neither laid out here) has no icon as well
      for (const p of apps) {
        const r = rows.find((x) => x.id === p.utopia.id)!;
        if (r.loose) expect(screen.queryAllByText(p.name, { exact: true }).length, p.name).toBe(r.here ? 0 : 1);
      }
      expect(errors).toEqual([]);
      spy.mockRestore();
    });
  });
});

it("the two columns give their sections the whole width: a phone gave a column at its start only what its words need, so a name beside an icon got one letter per line and the sections lay over each other", () => {
  const all = JSON.stringify(JSON.parse(readFileSync("apps/system/start.utopia.json", "utf8")));
  for (const id of ["colA", "colB"]) expect(all.match(new RegExp(`\\{"id":"${id}"[^}]*\\}`))?.[0], id).not.toContain('"align"');
});
