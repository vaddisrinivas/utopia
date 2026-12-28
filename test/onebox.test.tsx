// @vitest-environment jsdom
// The one box: apps found by name (any script), the order of the groups, Enter opens the top hit, Ask and Create get the text, the old routes stay, the language globe.
import { cleanup } from "@testing-library/react";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const go = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => true }));
const at = vi.hoisted(() => ({ path: "/" }));
vi.doMock("expo-router", () => ({ router: go, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), usePathname: () => at.path }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { boxHits, matchApps } = await import("@utopia/runtime/onebox");
const { en } = await import("../src/shell/strings/en");

const mk = (name: string, description = "", category?: string, id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "x") => ({ name, description, utopia: { v: 1, id, ...(category && { category }) }, messages: [] }) as unknown as UtopiaPackage;
const apps = [mk("Cairn", "Hiking trail log", "health"), mk("Notes", "Quick notes about anything"), mk("Money", "Track what you spend", "finance"), mk("ノート", "メモ帳", undefined, "note-jp"), mk("Заметки", "Ваши заметки", undefined, "zametki"), mk("नोट्स", "मेरे नोट", undefined, "notes-hi")];
const names = (l: UtopiaPackage[]) => l.map((a) => a.name);

beforeEach(() => { disk.clear(); go.push.mockClear(); });
afterEach(cleanup);

describe("finding apps by name", () => {
  it("name first, then description and category; typos too", () => {
    expect(names(matchApps(apps, "cairn"))[0]).toBe("Cairn");
    expect(names(matchApps(apps, "CAIRN"))[0]).toBe("Cairn");
    expect(names(matchApps(apps, "cai"))).toEqual(["Cairn"]);
    expect(names(matchApps(apps, "spend"))).toEqual(["Money"]); // by description
    expect(names(matchApps(apps, "finance"))).toEqual(["Money"]); // by category
    expect(names(matchApps(apps, "nots"))).toContain("Notes"); // a slip
    expect(matchApps(apps, "  ")).toEqual([]);
  });
  it("a name beats a description that mentions it", () => {
    expect(names(matchApps(apps, "notes"))[0]).toBe("Notes");
  });
  it("works in other scripts", () => {
    expect(names(matchApps(apps, "ノート"))[0]).toBe("ノート");
    expect(names(matchApps(apps, "заметк"))[0]).toBe("Заметки");
    expect(names(matchApps(apps, "नोट"))[0]).toBe("नोट्स");
  });
});

describe("the order of the rows", () => {
  const store = [mk("Cairn Pro", "More trails", undefined, "cairn-pro"), mk("Cairn", "Hiking trail log", undefined, "cairn")];
  const data = [{ app: apps[0], text: "Cairn summit" }] as never;
  it("Apps, Get (not the ones you have), In your apps, Ask, Create", () => {
    const k = boxHits("cairn", { apps, store, data, ask: true, create: true }).map((h) => `${h.kind}:${"app" in h ? h.app.name : ""}`);
    expect(k).toEqual(["app:Cairn", "get:Cairn Pro", "data:", "ask:", "create:"]);
  });
  it("Ask and Create are left out where the build hides them; nothing for an empty box", () => {
    expect(boxHits("zzz", { apps, store, data: [], ask: false, create: false })).toEqual([]);
    expect(boxHits("", { apps, store, data: [], ask: true, create: true })).toEqual([]);
    expect(boxHits("zzz", { apps, store, data: [], ask: true, create: true }).map((h) => h.kind)).toEqual(["ask", "create"]);
  });
});

describe("a pasted Utopia code", () => {
  const share = 'utopia-share:{"relay":"https://relay.example","code":"aaaa-bbbb","app":"cairn","owner":"00"}';
  it("a share link, a sync pairing or an app link is one row, nothing else", () => {
    const o = { apps, store: [], data: [], ask: true, create: true };
    expect(boxHits(share, o)).toEqual([{ kind: "code", code: "share" }]);
    expect(boxHits('  utopia-sync:{"code":"x"} ', o)).toEqual([{ kind: "code", code: "sync" }]);
    expect(boxHits("https://example.org/open#zABC", o)).toEqual([{ kind: "code", code: "app" }]);
    expect(boxHits("how do I share /open# links", o).map((h) => h.kind)).toEqual(["ask", "create"]); // prose is not a code
  });
});

describe("the old routes", () => {
  it("/find, /create and /chat are still screens; ⌘K goes to /find", () => {
    for (const r of ["find", "create", "chat"]) expect(existsSync(`src/app/${r}.tsx`), r).toBe(true);
    expect(readFileSync("src/app/find.tsx", "utf8")).toContain('id="find"');
    expect(readFileSync("src/shell/keys.web.ts", "utf8")).toContain('router.push("/find")');
  });
});

describe("the language", () => {
  it("every new string is in English and in every other language", async () => {
    const keys = ["launch.apps", "launch.getGroup", "launch.inApps", "launch.suggest", "launch.createQ", "launch.createSub"];
    for (const l of ["de", "es", "fr", "pt", "id", "ru", "ja", "zh", "ar", "hi", "mr", "ta", "te", "kn"]) {
      const table = (await import(`../src/shell/strings/table/${l}.json`)).default;
      for (const k of keys) expect(table[k], `${l} ${k}`).toBeTruthy();
    }
    for (const k of keys) expect((en as Record<string, unknown>)[k], k).toBeTruthy();
  });
});

describe("an exact app name comes first", () => {
  const money = mk("Money", "Your bank and spending"), showcase = mk("Showcase", "A kit of every block");
  const kid = mk("Kid Bank", "Pocket money for children");
  const o = (mine: UtopiaPackage[], store: UtopiaPackage[]) => ({ apps: mine, store, data: [], ask: false, create: false });
  const rows = (q: string, mine: UtopiaPackage[], store: UtopiaPackage[]) => boxHits(q, o(mine, store)).map((h) => `${h.kind}:${"app" in h ? h.app.name : ""}`);
  it("a store app named as typed, above installed partial matches; the typo match goes", () => {
    expect(rows("Kid Bank", [money, showcase], [kid])).toEqual(["get:Kid Bank", "app:Money"]);
  });
  it("an installed app named as typed stays first", () => {
    expect(rows("Money", [showcase, money], [mk("Money Jar")])).toEqual(["app:Money", "get:Money Jar"]);
  });
  it("installed before store when both are named as typed", () => {
    expect(rows("kid bank", [money, mk("Kid Bank", "", undefined, "kid-mine")], [kid]).slice(0, 2)).toEqual(["app:Kid Bank", "get:Kid Bank"]);
  });
  it("case, accents and extra spaces do not matter", () => {
    expect(rows("  KID   bánk ", [money], [kid])[0]).toBe("get:Kid Bank");
    expect(rows("cafe", [mk("Cafe Finder")], [mk("Café")])[0]).toBe("get:Café");
  });
  it("a partial name keeps the order: installed first", () => {
    expect(rows("kid ban", [money, showcase], [kid]).at(-1)).toBe("get:Kid Bank");
  });
  it("a typo with no exact name is still found", () => {
    expect(rows("kid bamk", [], [kid])).toEqual(["get:Kid Bank"]);
    expect(rows("shwcase", [showcase], [kid])).toEqual(["app:Showcase"]);
  });
});

describe("what Enter takes", () => {
  const all = (q: string, go: Parameters<typeof boxHits>[1]["go"] = []) => boxHits(q, { apps: [], store: [mk("Cairn Pro")], data: [{ app: apps[1]!, key: "items", text: "milk" }], go, ask: true, create: true }).map((h) => h.kind);
  it("a setting that matches comes before an app to get", () => {
    expect(all("cairn p", [{ kind: "go", to: "/settings/appearance", icon: "x", label: "Appearance" }])[0]).toBe("go");
  });
  it("a sentence that names no app is asked, not opened", () => {
    expect(all("add oat milk to my shopping list").slice(0, 2)).toEqual(["ask", "create"]);
  });
});

it("the heading over apps you don't have reads as a heading, not as a stray Get button", () => expect(en["launch.getGroup"]).not.toBe(en["launch.get"]));
