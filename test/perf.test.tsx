// @vitest-environment jsdom
// Performance with 200 installed apps and a 5,000-item list, on demand: `PERF=1 npx vitest run test/perf.test.tsx`.
// Prints a table (ms: the first run, then the median and fastest of the next ones); run it before and after a change.
// jsdom through react-native-web is slower than a phone or a browser: compare the ratios, not the absolute times.
import { act, cleanup, render } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { createElement, useEffect, type ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { describe, expect, it, vi } from "vitest";

describe.runIf(process.env.PERF)("performance", () => {
  it("200 installed apps, a 5,000-row list", { timeout: 600_000 }, async () => {
    for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
    vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null }, useFocusEffect: (f: () => void) => useEffect(() => f(), [f]) }));
    vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
    const disk = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });
    const { initialData, parsePackage } = await import("../src/utopia/package");
    const { library } = await import("../src/utopia/device");
    const home = await import("../src/utopia/home");
    const { shelve, ranked } = await import("../src/shell/Folders");
    const { default: HomeScreen } = await import("../src/app/index");
    const view = await import("../src/renderer/AppView");
    const { AppRuntime } = await import("../src/utopia/runtime");

    const rows: [string, number, number, number][] = [];
    /** The first run (cold caches), then the median and fastest of `runs` more. */
    const time = async (name: string, f: () => unknown, runs = 9) => {
      const ms = async () => { const t0 = performance.now(); await f(); return performance.now() - t0; };
      const first = await ms(), t: number[] = [];
      for (let i = 0; i < runs; i++) t.push(await ms());
      t.sort((a, b) => a - b);
      rows.push([name, first, t[t.length >> 1], t[0]]);
    };

    // 200 apps spread over the catalog, each with its starting data saved (as after opening it once)
    const files = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).sort().filter((_, i) => i % 5 === 0).slice(0, 200);
    for (const f of files) {
      const p = parsePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")));
      library.install(p, "");
      library.save(p.utopia.id, initialData(p));
      library.grant(p.utopia.id); // allowed, so Search reads it
    }
    expect(library.ids()).toHaveLength(200);
    const busy = library.all().find((a) => a.utopia.widget?.length)!; // an app with a widget whose data changes between runs
    let n = 0;
    const touch = () => library.save(busy.utopia.id, { ...library.data(busy.utopia.id), $perf: ++n });

    const read = ((home as Record<string, unknown>).installed ?? library.all) as typeof library.all; // what home reads its apps with
    await time("library.all()", () => library.all());
    await time("the apps home reads (installed(), else library.all())", () => read());
    await time("home screen render (Springboard)", () => (render(createElement(HomeScreen)), cleanup()));
    await time("home screen render, one app's data changed", () => (touch(), render(createElement(HomeScreen)), cleanup()));
    const apps = read(), mine = apps.find((a) => a.utopia.id === busy.utopia.id)!;
    await time("widget() for every app", () => apps.forEach(home.widget));
    await time("widget() for one app whose data changed", () => (touch(), home.widget(mine)));
    await time("sidebar: shelve(ranked())", () => shelve(ranked()));
    await time("comingUp(every app)", () => home.comingUp(apps));
    await time("find() with no match (reads every list)", () => home.find("zzqx", apps, 50, 1e9));

    // a long list (PERF_ROWS, default 5,000): Action Items' actions, searched and sorted by due, in the scroller the app screen uses
    const N = Number(process.env.PERF_ROWS) || 5000, T = `${N.toLocaleString()}-row list`;
    const app = parsePackage(JSON.parse(readFileSync("apps/action-items.utopia.json", "utf8")));
    const actions = Array.from({ length: N }, (_, i) => ({ id: `a${i}`, action: `Action ${i}`, owner: ["Ana", "Ben", "Chloe"][i % 3], due: `2027-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, done: i % 5 === 0 }));
    const rt = new AppRuntime(app, { ...initialData(app), actions });
    const Page = ((view as Record<string, unknown>).AppPage ?? ScrollView) as (p: { children: ReactNode }) => ReactNode;
    const screen = () => render(createElement(Page, null, createElement(view.AppView, { runtime: rt })));
    const cards = () => document.querySelectorAll('[role="button"]').length;
    await time(`${T}: first render`, () => (screen(), cleanup()), 3);
    screen();
    const shown = cards();
    await time(`${T}: one row changes`, () => act(async () => void rt.run([{ patch: "/actions", id: "a3", with: { action: `Changed ${++n}` } }], {})), 3);
    await time(`${T}: search (filter + sort + render)`, () => act(async () => void rt.run([{ set: "/ui/q", to: n++ % 2 ? "Action 7" : "Action 8" }], {})), 3);
    await time(`${T}: search cleared`, () => act(async () => void rt.run([{ set: "/ui/q", to: "" }], {})), 3);
    cleanup();

    console.log(`\n| 200 apps, long list | first | median | fastest |\n|---|--:|--:|--:|\n${rows.map(([k, ...v]) => `| ${k} | ${v.map((x) => x.toFixed(1)).join(" | ")} |`).join("\n")}\n(ms; ${shown} buttons on the list screen after the first render)\n`);
  });
});
